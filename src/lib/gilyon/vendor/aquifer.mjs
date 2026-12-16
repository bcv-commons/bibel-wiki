// Vendored from bcv-commons/gilyon adapters/js/aquifer.mjs at fe9792720cee717a571c4d4ea068a2135bf32c5b
// (2026-12-16), unchanged. To update: copy the file again and change the commit here.

// Aquifer -> Gilyon, converted where it is read (Node 20+ or a browser, no dependencies).
//
// Bible Aquifer (github.com/BibleAquifer) publishes notes and guides as one JSON file per
// resource, language and Bible book. This module reads those files from where their publisher
// keeps them and gives back a Gilyon collection in memory: a manifest, one annotation document
// per chapter and one body document per chapter and language (spec sections 9 and 16). Nothing
// is stored or republished; the wording is the publisher's current one. The files of the last books
// read stay in memory, so that the next chapter of a book is not fetched again; clearCache() lets them go.
//
//   load({ resource, book, languages, revision, anchors })   fetch and convert
//   convert({ resource, info, book, content, anchors })      convert what was fetched (no network)
//   reader(collection)                                       a read function for a Gilyon reader
//
// Aquifer ties a note to verses, so a converted note points at verses. Where an anchor table is
// given (`anchors`: a Gilyon collection published as anchors only, whose annotations have the
// identifiers this module makes), a note takes its word-level target from the table, as long as
// the table was made on the wording the note has now (see `x-anchoredOn` below).
//
// The module refuses input that is not in the shape it knows (AquiferFormatError) instead of
// converting it half. When Aquifer changes its format, this file is what changes.

export const VERSION = '0.3';
export const RAW = 'https://raw.githubusercontent.com/BibleAquifer';
export const HOME = 'https://gilyon.org/adapted/aquifer';   // identifiers only; nothing is served there

/** What this module knows about an Aquifer resource. Taken from each resource's metadata.json
 *  (12 MB per language, so it is not fetched when a note is read) on the date given. */
export const RESOURCES = {
  AquiferOpenStudyNotes: {
    title: 'Aquifer Open Study Notes', category: 'gilyon:note/study', language: 'eng', license: 'CC-BY-SA-4.0',
    attribution: 'Aquifer Open Study Notes © 2026 Mission Mutual (missionmutual.org), CC BY-SA 4.0. An adaptation of '
      + 'Tyndale Open Study Notes © 2023 Tyndale House Publishers, CC BY-SA 4.0.',
    seen: '2026-12-07',
  },
  UWTranslationNotes: {
    title: 'unfoldingWord Translation Notes (Aquifer)', category: 'gilyon:note/translation', language: 'eng',
    license: 'CC-BY-SA-4.0',
    attribution: 'unfoldingWord® Translation Notes © 2022 unfoldingWord (unfoldingword.org/utn), CC BY-SA 4.0, as '
      + 'published and adapted into other languages by Bible Aquifer.',
    seen: '2026-12-09',
  },
};

const BOOKS = ('GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM '
  + 'EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH '
  + '2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV').split(' ');   // Aquifer numbers them 01 to 66

/** Aquifer's language codes (ISO 639-3, two of them for scripts) as BCP 47 tags. */
const TAGS = { eng: 'en', arb: 'ar', fra: 'fr', hin: 'hi', ind: 'id', por: 'pt', rus: 'ru', spa: 'es', swh: 'sw',
  zht: 'zh-Hant', zhs: 'zh-Hans', fas: 'fa', guj: 'gu', nep: 'ne', hau: 'ha', nld: 'nl', bis: 'bi', tpi: 'tpi',
  apd: 'apd' };
const FOLDERS = { zht: 'zho-Hant', zhs: 'zho-Hans' };      // folder names: ISO 639-3 plus subtags (spec 16.2)

const ALLOWED = new Set(['p', 'br', 'em', 'strong', 'i', 'b', 'sup', 'sub', 'span', 'q', 'blockquote', 'ul', 'ol',
  'li', 'cite']);                                           // spec 9 rule 2, without `a`, which is handled apart
const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

export class AquiferFormatError extends Error {
  constructor(message, problems = []) {
    super(`${message}${problems.length ? ': ' + problems.slice(0, 5).join('; ') : ''}`);
    this.name = 'AquiferFormatError';
    this.problems = problems;
  }
}

// ---------------------------------------------------------------- small tools

const nfc = (s) => s.normalize('NFC');

export async function sha256(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const utf8 = (s) => new TextEncoder().encode(s);
const serialise = (obj) => utf8(JSON.stringify(obj, null, 1) + '\n');

/** '06001006', '06001009' -> 'JOS 1:6-9'. Verse 000 is a whole chapter, chapter 000 a whole book. */
export function reference(start, end = start) {
  const part = (r) => [BOOKS[Number(r.slice(0, 2)) - 1], Number(r.slice(2, 5)), Number(r.slice(5, 8))];
  const [b1, c1, v1] = part(start), [b2, c2, v2] = part(end);
  if (!b1 || !b2) throw new AquiferFormatError(`no such book in ${start}-${end}`);
  if (c1 === 0) return b1;
  if (v1 === 0) return b1 === b2 && c2 > c1 ? `${b1} ${c1}-${c2}` : `${b1} ${c1}`;
  if (b1 !== b2) return `${b1} ${c1}:${v1}`;                // a range over two books: its first verse
  if (c1 === c2) return v1 === v2 ? `${b1} ${c1}:${v1}` : `${b1} ${c1}:${v1}-${v2}`;
  return `${b1} ${c1}:${v1}-${c2}:${v2}`;
}

/** Aquifer's HTML as the restricted HTML of a Gilyon body (spec 9 rule 2).
 *  A Scripture reference becomes a `bible:` link and is returned; other attributes are dropped.
 *  -> {value, references: [ref, ...], dropped: [tag name, ...]} */
export function html(content) {
  const references = [], dropped = [], open = [];
  const attr = (attrs, name) => (new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs) || []).slice(1).find((x) => x !== undefined);
  const value = content.replace(/<(\/?)([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g, (_, close, raw, attrs) => {
    const tag = raw.toLowerCase();
    if (tag === 'data' || tag === 'a') {
      if (close) return open.pop() || '';
      let out = '';
      const start = attr(attrs, 'data-start-ref'), href = attr(attrs, 'href');
      if (tag === 'data' && /bible-ref/.test(attr(attrs, 'class') || '') && /^\d{8}$/.test(start || '')) {
        const end = attr(attrs, 'data-end-ref');
        const ref = reference(start, /^\d{8}$/.test(end || '') ? end : start);
        references.push(ref);
        out = `<a href="bible:${ref.replace(' ', '.')}">`;
      } else if (tag === 'a' && /^https?:\/\/[^\s"<>]+$/.test(href || '')) {
        out = `<a href="${href}">`;
      }
      open.push(out ? '</a>' : '');
      return out;
    }
    if (HEADINGS.has(tag)) return close ? '</strong></p>' : '<p><strong>';
    if (ALLOWED.has(tag)) return tag === 'br' ? '<br>' : `<${close}${tag}>`;
    if (!dropped.includes(tag)) dropped.push(tag);
    return '';
  });
  return { value: nfc(value), references, dropped };
}

// ---------------------------------------------------------------- conversion

function check(items, lang, bookNumber) {
  if (!Array.isArray(items)) throw new AquiferFormatError(`${lang}: the file is not a list of notes`);
  const problems = [];
  for (const [i, x] of items.entries()) {
    const where = `${lang}[${i}]`;
    if (typeof x !== 'object' || x === null) { problems.push(`${where}: not an object`); continue; }
    if (!/^[A-Za-z0-9_.-]+$/.test(String(x.reference_id ?? ''))) problems.push(`${where}: reference_id`);   // a number, or a name such as en_tn_JOS_n9z0
    if (!/^\d{8}(-\d{8})?$/.test(x.index_reference || '')) problems.push(`${where}: index_reference`);
    else if (Number(x.index_reference.slice(0, 2)) !== bookNumber) problems.push(`${where}: a note of another book`);
    if (typeof x.content !== 'string') problems.push(`${where}: content`);
    if (x.language !== lang) problems.push(`${where}: language ${x.language}`);
  }
  if (problems.length) throw new AquiferFormatError('Aquifer files are not in the form this adapter knows', problems);
}

/** Convert the notes of one book.
 *  resource  Aquifer's name of the resource (its repository).
 *  info      {title, category, language, license, attribution}; default RESOURCES[resource].
 *  book      'JOS'.
 *  content   {eng: [...], fra: [...]}: the parsed <lang>/json/<NN>.content.json of each language;
 *            the resource's own language must be among them.
 *  revision  the revision the files were read at, for the record ('main').
 *  anchors   optional {texts, annotations}: annotations with the identifiers made here, each with
 *            a word-level `target` and `x-anchoredOn: {sha256}`, the SHA-256 of the `content` (in
 *            the resource's own language) the anchor was made on.
 *  -> collection {id, manifestUrl, manifest, files: Map(path -> object), bytes: Map(path -> Uint8Array), report} */
export async function convert({ resource, info = RESOURCES[resource], book, content, revision = 'main', anchors = null }) {
  if (!info) throw new Error(`unknown Aquifer resource ${resource}: give its info`);
  const bookNumber = BOOKS.indexOf(book) + 1;
  if (!bookNumber) throw new Error(`no such book: ${book}`);
  const src = info.language;
  if (!content[src]) throw new Error(`the notes in ${src}, the resource's own language, are needed`);
  for (const [lang, items] of Object.entries(content)) check(items, lang, bookNumber);

  const home = `${HOME}/${resource}`, root = `${home}/${book}`, low = book.toLowerCase();
  const sourceUrl = `https://github.com/BibleAquifer/${resource}/tree/${revision}`;
  const anchored = new Map((anchors?.annotations || []).map((a) => [a.id, a]));
  const report = { notes: 0, skipped: [], dropped: [], anchored: 0, stale: [], languages: {} };
  const texts = { ref: { role: 'reference', versification: 'eng' } };
  const tag = (lang) => TAGS[lang] || lang;

  // the notes, in the order of the source, by chapter
  const chapters = new Map();                               // chapter -> [{annotation, key, last}]
  const digests = new Map();                                // reference_id -> digest of the source wording
  for (const x of content[src]) {
    if (x.media_type !== 'Text') { report.skipped.push(`${x.reference_id}: ${x.media_type}`); continue; }
    const [start, end = start] = x.index_reference.split('-');
    const ref = reference(start, end);
    const id = `${home}/a/${x.reference_id}`;
    const { references } = html(x.content);
    let target = { text: 'ref', selector: { type: 'Passage', ref } };
    let category = [info.category];
    const anchor = anchored.get(id);
    const digest = await sha256(utf8(x.content));
    digests.set(String(x.reference_id), digest);
    if (anchor) {
      if (anchor['x-anchoredOn']?.sha256 === digest) {
        target = anchor.target;
        if (anchor.category) category = anchor.category;
        report.anchored += 1;
      } else {
        report.stale.push(id);                              // the note was reworded since: back to the verses
      }
    }
    const annotation = { id, motivation: 'commenting', category, target };
    const links = [...new Set(references)].map((r) => ({ rel: 'crossReference', target: { text: 'ref', selector: { type: 'Passage', ref: r } } }));
    const seen = new Set();
    for (const e of x.associations?.acai || []) {            // Aquifer's own links to ACAI entities
      if (e.type === 'keyterm' || !e.id || seen.has(e.id)) continue;
      seen.add(e.id);
      links.push({ rel: 'about', entity: `acai:${e.id}`, ...(e.preferred_label ? { label: { en: nfc(e.preferred_label) } } : {}) });
    }
    if (links.length) annotation.links = links;
    annotation.source = { noteId: String(x.reference_id) };
    const chapter = Number(start.slice(2, 5));
    const last = Math.max(chapter, Number(end.slice(0, 2)) === bookNumber ? Number(end.slice(2, 5)) : chapter);
    if (!chapters.has(chapter)) chapters.set(chapter, []);
    chapters.get(chapter).push({ annotation, key: String(x.reference_id), last });
    report.notes += 1;
  }
  if (report.anchored) Object.assign(texts, Object.fromEntries(Object.entries(anchors.texts || {}).filter(([, t]) => t.role === 'base')));

  const wording = {};                                       // lang -> reference_id -> note
  for (const [lang, items] of Object.entries(content)) {
    wording[lang] = new Map(items.filter((x) => x.media_type === 'Text').map((x) => [String(x.reference_id), x]));
  }
  const credit = { license: info.license,
    attribution: `${info.attribution} Converted to Gilyon where it is read, by the bcv-commons Aquifer adapter ${VERSION}; changes are listed in the description.` };
  const description = `${info.title} on ${book}, read from Bible Aquifer (${sourceUrl}) and converted to Gilyon where it is `
    + 'read; this collection is not stored or published by anyone. Each annotation is one note of the source, at the '
    + 'verses the source gives' + (report.anchored ? ', or at the Hebrew or Greek words an anchor table gives for it' : '')
    + '. `source.noteId` is the source\'s `reference_id`, the same for a note in every language. Changes from the '
    + 'original: the HTML is reduced to the elements a Gilyon body may have; a Scripture reference is a `bible:` link '
    + 'and is repeated in `links`; headings are bold paragraphs; links to other Aquifer resources are plain text; the '
    + 'ACAI entities the source associates with a note (not its key terms) are in `links` as `about`. The source does '
    + 'not say how its translations were made (`unstated`); `x-reviewLevel` in a body document is the source\'s own review level.';

  const files = new Map(), bytes = new Map(), entries = [];
  const put = async (path, obj) => { const b = serialise(obj); files.set(path, obj); bytes.set(path, b); return sha256(b); };
  let total = 0;
  for (const chapter of [...chapters.keys()].sort((a, b) => a - b)) {
    const notes = chapters.get(chapter);
    const stem = `${low}${String(chapter).padStart(3, '0')}`;
    const last = Math.max(...notes.map((n) => n.last));
    const place = chapter === 0 ? book : last > chapter ? `${book} ${chapter}-${last}` : `${book} ${chapter}`;
    const docId = `${root}/${stem}.gilyon.json`;
    const word = notes.some((n) => n.annotation.target.selector.type !== 'Passage');
    const doc = { gilyon: '0.1', conformsTo: word ? 1 : 0, id: docId, bodies: 'separate',
      meta: { title: `${info.title}: ${place}`, description, ...credit, status: 'draft',
        source: { title: info.title, url: sourceUrl },
        generator: { name: 'adapters/js/aquifer.mjs (bcv-commons/gilyon)', type: 'Software', version: VERSION } },
      texts, annotations: notes.map((n) => n.annotation) };
    const entry = { path: `${stem}.gilyon.json`, id: docId, books: [book], ref: place, annotations: notes.length,
      sha256: await put(`${stem}.gilyon.json`, doc), bodies: {} };
    for (const lang of Object.keys(content)) {
      const list = [], levels = new Set();
      for (const n of notes) {
        const x = wording[lang].get(n.key);
        if (!x) continue;
        const { value, dropped } = html(x.content);
        for (const d of dropped) if (!report.dropped.includes(d)) report.dropped.push(d);
        levels.add(x.review_level ?? 'not stated');
        list.push({ annotation: n.annotation.id, body: [{ value, format: 'text/html' }] });
      }
      report.languages[lang] = (report.languages[lang] || 0) + list.length;
      if (!list.length) continue;
      const folder = FOLDERS[lang] || lang;
      const path = `${folder}/${stem}.gilyon-bodies.json`, id = `${root}/${path}`;
      const bdoc = { gilyon: '0.1', id, of: docId,
        meta: { title: `${info.title}: ${place} (${tag(lang)})`, language: tag(lang), ...credit, status: 'draft',
          source: { title: info.title, url: `${sourceUrl}/${lang}` }, 'x-reviewLevel': [...levels].sort().join(', ') },
        ...(lang === src ? {} : { translationOf: tag(src), translation: { status: 'unstated' } }), entries: list };
      entry.bodies[tag(lang)] = { path, id, entries: list.length, sha256: await put(path, bdoc) };
    }
    entries.push(entry);
    total += notes.length;
  }
  const languages = {};
  for (const lang of Object.keys(content)) if (report.languages[lang]) languages[tag(lang)] = { dir: FOLDERS[lang] || lang };
  const manifest = { gilyon: '0.1', id: root, title: { en: `${info.title} on ${book}` }, description, ...credit, texts,
    sourceLanguage: tag(src), languages, files: entries };
  await put('manifest.json', manifest);
  return { id: root, manifestUrl: `${root}/manifest.json`, manifest, files, bytes, report };
}

// ---------------------------------------------------------------- fetching

const KEEP = 12;                                             // book files and anchor tables kept, per fetcher
let cache = new WeakMap();                                   // fetcher -> key -> Promise; gone with its fetcher

/** Let go of the files kept in memory. */
export function clearCache() { cache = new WeakMap(); }

/** What `make` gives for this key, made once. Every caller gets a copy of its own. */
async function once(key, fetcher, make) {
  if (!cache.has(fetcher)) cache.set(fetcher, new Map());
  const kept = cache.get(fetcher);
  const hit = kept.get(key) || make().catch((e) => { kept.delete(key); throw e; });
  kept.delete(key); kept.set(key, hit);                      // the most recently used last
  for (const old of [...kept.keys()].slice(0, Math.max(0, kept.size - KEEP))) kept.delete(old);
  return structuredClone(await hit);
}

async function getJson(url, fetcher, optional = false) {
  const res = await fetcher(url);
  if (optional && res.status === 404) return null;
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

/** The annotations of an anchor table for one book: `manifestUrl` is the manifest of a Gilyon
 *  collection published as anchors only. -> {texts, annotations} */
export async function anchorTable(manifestUrl, book, fetcher = fetch) {
  const manifest = await getJson(manifestUrl, fetcher);
  const annotations = [];
  for (const entry of manifest.files || []) {
    if (!entry.books.includes(book)) continue;
    const doc = await getJson(new URL(entry.path, manifestUrl).href, fetcher);
    annotations.push(...doc.annotations);
  }
  return { texts: manifest.texts, annotations };
}

/** Fetch the notes of one book from Aquifer and convert them.
 *  languages  Aquifer language codes besides the resource's own ('fra', 'arb'); a language the
 *             resource does not have is left out and named in `report.missing`.
 *  revision   'main' for the latest, or a commit to pin what is read.
 *  The files are kept in memory (the last 12 read): clearCache() before reading 'main' anew.
 *  anchors    the manifest address of an anchor table, or what anchorTable() returns. */
export async function load({ resource, info = RESOURCES[resource], book, languages = [], revision = 'main', anchors = null, fetcher = fetch }) {
  if (!info) throw new Error(`unknown Aquifer resource ${resource}: give its info`);
  const number = String(BOOKS.indexOf(book) + 1).padStart(2, '0');
  if (number === '00') throw new Error(`no such book: ${book}`);
  const content = {}, missing = [];
  for (const lang of [info.language, ...languages.filter((l) => l !== info.language)]) {
    const url = `${RAW}/${resource}/${revision}/${lang}/json/${number}.content.json`;
    const items = await once(url, fetcher, () => getJson(url, fetcher, lang !== info.language));
    if (items) content[lang] = items; else missing.push(lang);
  }
  const table = typeof anchors === 'string' ? await once(`${anchors}#${book}`, fetcher, () => anchorTable(anchors, book, fetcher)) : anchors;
  const collection = await convert({ resource, info, book, content, revision, anchors: table });
  collection.report.missing = missing;
  return collection;
}

/** A read function over a converted collection, for a reader that takes one
 *  (examples/code/js/gilyon.mjs: chapter(manifestUrl, book, chapters, language, read)).
 *  Addresses of the collection are answered from memory, every other address is fetched. */
export function reader(collection, fallback = null) {
  const base = collection.manifestUrl.replace(/manifest\.json$/, '');
  return async (url, hash) => {
    if (url.startsWith(base)) {
      const path = url.slice(base.length);
      if (!collection.bytes.has(path)) throw new Error(`${url}: not in the converted collection`);
      if (hash && (await sha256(collection.bytes.get(path))) !== hash) throw new Error(`${url}: SHA-256 differs`);
      return collection.files.get(path);
    }
    if (!fallback) throw new Error(`${url}: outside the converted collection`);
    return fallback(url, hash);
  };
}
