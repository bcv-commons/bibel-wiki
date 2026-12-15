// Vendored from bcv-commons/gilyon adapters/js/helloao.mjs at e21642b0cfa61fba7d2f2e6b600b5560ca15e077
// (2026-12-15), unchanged. To update: copy the file again and change the commit here.

// HelloAO -> Gilyon, converted where it is read (Node 20+ or a browser, no dependencies).
//
// The Free Use Bible API (bible.helloao.org, AO Lab) serves cross references, commentaries and a
// Hebrew and Greek lexicon as JSON files. This module reads them where they are published and gives
// back a Gilyon collection in memory (spec sections 9 and 16). Nothing is stored or republished; the
// wording is the publisher's current one.
//
//   load({ source, book, chapters })        'cross-references' or 'commentary:<id>', fetched and converted
//   convert({ source, book, chapters })     the same from parsed chapter files (no network)
//   lexicon({ lexemes })                    dictionary notes on the lexemes asked for, fetched and converted
//   convertLexicon({ entries })             the same from parsed entry files (no network)
//   reader(collection)                      a read function for a Gilyon reader
//
// The notes and references are stated on verses in the English numbering, so the annotations point at
// verses (text `ref`). The lexicon's are on lexemes (spec 7.6), not on places in the text.
//
// The module refuses input that is not in the shape it knows, or whose publisher states another licence
// than the one recorded here (HelloaoFormatError).

export const VERSION = '0.1';
export const API = 'https://bible.helloao.org/api';
export const HOME = 'https://gilyon.org/adapted/helloao';  // identifiers only; nothing is served there

const BOOKS = ('GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM '
  + 'EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH '
  + '2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV').split(' ');

const PD = { license: 'LicenseRef-PublicDomain' };
const CC_PD = 'https://creativecommons.org/publicdomain/mark/1.0/';
const sword = (module) => `https://www.crosswire.org/sword/modules/ModInfo.jsp?modName=${module}`;
const pd = (title, licenseUrl, more = {}) => ({ title, language: 'en', category: 'gilyon:note/study', ...PD, licenseUrl, ...more });

/** The commentaries this module knows, as HelloAO names them, with their licence as stated at `licenseUrl`
 *  on 2026-12-15. `introductions`: HelloAO's chapter introductions are used. Only where they belong to the
 *  chapter: in several others the introduction of a book's first chapter is the end of the book before it.
 *  `labels`: a note opens with the verses it is about ("1:1-9").
 *  Left out: `family` and `geneva`, for which CrossWire states no licence. */
export const COMMENTARIES = {
  abbott: pd('Illustrated New Testament (Abbott)', sword('Abbott')),
  'adam-clarke': pd("Adam Clarke's Commentary", sword('Clarke'), { introductions: true }),
  barnes: pd("Barnes' New Testament Notes", sword('Barnes')),
  burkitt: pd("Burkitt's Expository Notes", sword('Burkitt')),
  calvincommentaries: pd("Calvin's Collected Commentaries", sword('CalvinCommentaries')),
  catena: pd('Catena Aurea (Thomas Aquinas)', sword('Catena')),
  dtn: pd('Darby Translation Notes', sword('DTN')),
  dutkant: pd('Kanttekeningen Statenvertaling', sword('DutKant'), { language: 'nl' }),
  'jamieson-fausset-brown': pd('Jamieson-Fausset-Brown Bible Commentary', CC_PD, { introductions: true }),
  'john-calvin': pd("John Calvin's Commentaries", CC_PD),
  'john-gill': pd('John Gill Bible Commentary', CC_PD),
  'keil-delitzsch': pd('Keil and Delitzsch Old Testament Commentary', CC_PD, { introductions: true }),
  lightfoot: pd('John Lightfoot Commentary', sword('Lightfoot')),
  luther: pd("Luther's Commentary on Selected Bible Passages", sword('Luther')),
  mak: pd('Matthias Ansorgs Kommentar', sword('MAK'), { language: 'de' }),
  'matthew-henry': pd('Matthew Henry Bible Commentary', CC_PD, { introductions: true }),
  pnt: pd("The People's New Testament", sword('PNT')),
  quotingpassages: pd('Scripture Passages Quoting Scripture', sword('QuotingPassages')),
  rieger: pd('Carl Heinrich Riegers Kommentar', sword('Rieger'), { language: 'de' }),
  scofield: pd('Scofield Reference Notes, 1917 Edition', sword('Scofield')),
  spurious: pd("Tischendorf's Spurious Passages of the Greek New Testament", sword('Spurious'), { category: 'gilyon:note/textual' }),
  tfg: pd('The Fourfold Gospel and Commentary on Acts of Apostles', sword('TFG')),
  tsk: pd('Treasury of Scripture Knowledge', sword('TSK')),
  tyndale: { title: 'Tyndale Open Study Notes', language: 'en', category: 'gilyon:note/study', license: 'CC-BY-SA-4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/', labels: true,
    credit: 'Tyndale Open Study Notes © Tyndale House Publishers, CC BY-SA 4.0' },
};

const CC_BY = 'https://creativecommons.org/licenses/by/4.0/';
export const CROSS_REFERENCES = { dataset: 'open-cross-ref', title: 'Bible Cross References (OpenBible.info)',
  license: 'CC-BY-4.0', licenseUrl: CC_BY, credit: 'Cross references: OpenBible.info (www.openbible.info/labs/cross-references/), CC BY 4.0' };
export const LEXICON = { dataset: 'stepbible-lexicon', title: 'STEPBible Brief Lexicons', license: 'CC-BY-4.0', licenseUrl: CC_BY,
  credit: 'Translators Brief lexicons of Extended Strongs, STEPBible.org (Tyndale House, Cambridge), CC BY 4.0, based on work at github.com/STEPBible/STEPBible-Data' };

export class HelloaoFormatError extends Error {
  constructor(message, problems = []) {
    super(`${message}${problems.length ? ': ' + problems.slice(0, 5).join('; ') : ''}`);
    this.name = 'HelloaoFormatError';
    this.problems = problems;
  }
}

// ---------------------------------------------------------------- small tools

const nfc = (s) => s.normalize('NFC');

export async function sha256(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const serialise = (obj) => new TextEncoder().encode(JSON.stringify(obj, null, 1) + '\n');

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', laquo: '«', raquo: '»', auml: 'ä', ouml: 'ö',
  uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', ndash: '–', mdash: '—', hellip: '…', eacute: 'é', egrave: 'è',
  agrave: 'à', bdquo: '„', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', sect: '§', deg: '°' };
const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A note's plain text as the restricted HTML of a Gilyon body: one <p> per line. What is left in it of
 *  the markup it was made from (tags, character references) is resolved. */
export function html(text) {
  const plain = text.replace(/<\/?[a-zA-Z][^<>]*>/g, ' ')
    .replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (all, dec, hex, name) => {
      if (name) return NAMED[name] ?? all;
      const code = dec ? Number(dec) : parseInt(hex, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
    });
  return nfc(plain).split(/\n+/).map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean)
    .map((line) => `<p>${escape(line)}</p>`).join('');
}

/** '1:1-9 God confirmed …' -> {ref: 'JOS 1:1-9', last: 1, label: '1:1-9'}; null where the note opens otherwise. */
export function labelled(text, book, chapter) {
  const m = /^(\d+):(\d+)(?:[-–](?:(\d+):)?(\d+))?(?=\s)/.exec(text);
  if (!m || Number(m[1]) !== chapter) return null;
  const v1 = Number(m[2]), c2 = m[3] ? Number(m[3]) : chapter, v2 = m[4] ? Number(m[4]) : v1;
  if (c2 < chapter || (c2 === chapter && v2 < v1)) return null;
  const end = c2 > chapter ? `-${c2}:${v2}` : v2 > v1 ? `-${v2}` : '';
  return { ref: `${book} ${chapter}:${v1}${end}`, last: c2, label: `${v1}${end.replace(':', '.')}` };
}

// ---------------------------------------------------------------- conversion

function sourceOf(source) {
  if (source === 'cross-references') return { kind: 'references', info: CROSS_REFERENCES, path: `d/${CROSS_REFERENCES.dataset}` };
  const id = /^commentary:([a-z0-9-]+)$/.exec(source)?.[1];
  const info = id && Object.hasOwn(COMMENTARIES, id) ? COMMENTARIES[id] : null;
  if (!info) throw new Error(`unknown HelloAO source ${source}: cross-references, or commentary: and one of ${Object.keys(COMMENTARIES).join(', ')}`);
  return { kind: 'commentary', id, info, path: `c/${id}` };
}

const whole = (n) => Number.isInteger(n) && n > 0;

function check(data, { kind, info }, book) {
  const problems = [], about = kind === 'references' ? data?.dataset : data?.commentary;
  if (about?.licenseUrl !== info.licenseUrl) problems.push(`licence ${about?.licenseUrl}, not ${info.licenseUrl}`);
  if (data?.book?.id !== book) problems.push(`book ${data?.book?.id}`);
  if (!whole(data?.chapter?.number) || !Array.isArray(data.chapter.content)) problems.push('no chapter content');
  else for (const [i, x] of data.chapter.content.entries()) {
    const where = `${book} ${data.chapter.number}, item ${i + 1}`;
    if (kind === 'references') {
      if (!whole(x.verse) || !Array.isArray(x.references)) problems.push(where);
      else for (const r of x.references) {
        if (!BOOKS.includes(r.book) || !whole(r.chapter) || !whole(r.verse) || !Number.isFinite(r.score)
          || (r.endVerse !== undefined && !whole(r.endVerse)) || 'endChapter' in r) problems.push(`${where}: ${JSON.stringify(r)}`);
      }
    } else if (x.type !== 'verse' || !whole(x.number) || !Array.isArray(x.content) || x.content.some((t) => typeof t !== 'string')) problems.push(where);
  }
  if (problems.length) throw new HelloaoFormatError('HelloAO files are not in the form this adapter knows', problems);
}

const passage = (ref) => ({ text: 'ref', selector: { type: 'Passage', ref } });

/** Convert chapters of one book.
 *  source    'cross-references' or 'commentary:<id>' (COMMENTARIES)
 *  chapters  the parsed chapter files
 *  minScore  cross references: the lowest score taken. The score is OpenBible.info's balance of votes; 1 (the
 *            default) leaves out what was voted down.
 *  top       cross references: at most so many per verse, the best first (default: all)
 *  -> collection {id, manifestUrl, manifest, files: Map(path -> object), bytes: Map(path -> Uint8Array), report} */
export async function convert({ source, book, chapters, minScore = 1, top = Infinity }) {
  if (!BOOKS.includes(book)) throw new Error(`no such book: ${book}`);
  const s = sourceOf(source), { kind, info, path } = s;
  for (const data of chapters) check(data, s, book);
  const home = `${HOME}/${kind === 'references' ? 'cross-references' : s.id}`, root = `${home}/${book}`, low = book.toLowerCase();
  const sourceUrl = `${API}/${path}`;
  const report = { annotations: 0, references: 0, belowScore: 0, damaged: [], empty: [], missing: [] };
  const description = kind === 'references'
    ? `${info.title} on ${book}, read from the Free Use Bible API (${sourceUrl}) and converted to Gilyon where it is read; this `
      + 'collection is not stored or published by anyone. One annotation per verse, with its references as links, the best '
      + `first; \`x-score\` is the source's score. Changes from the original: references with a score under ${minScore} are left out`
      + `${top === Infinity ? '' : `, and all but the first ${top} of a verse`}.`
    : `${info.title} on ${book}, read from the Free Use Bible API (${sourceUrl}) and converted to Gilyon where it is read; this `
      + 'collection is not stored or published by anyone. Changes from the original: each line is a paragraph; leftover markup '
      + `is resolved${info.labels ? '; a note that opens with its verses is placed at all of them' : ''}`
      + `${info.introductions ? '' : '; chapter introductions, if the source has any, are left out'}.`;
  const credit = { license: info.license, ...(info.license.startsWith('LicenseRef-') ? { licenseUrl: info.licenseUrl } : {}),
    attribution: `${info.credit || `${info.title}, public domain`}; served by the Free Use Bible API (bible.helloao.org, AO Lab). `
      + `Converted to Gilyon where it is read, by the bcv-commons HelloAO adapter ${VERSION}; changes are listed in the description.` };
  const texts = { ref: { role: 'reference', versification: 'eng' } };

  const files = new Map(), bytes = new Map(), entries = [];
  const put = async (p, obj) => { const b = serialise(obj); files.set(p, obj); bytes.set(p, b); return sha256(b); };
  for (const data of [...chapters].sort((a, b) => a.chapter.number - b.chapter.number)) {
    const { number: chapter, content, introduction } = data.chapter;
    const out = [], used = new Map();
    let last = chapter;
    const add = (name, annotation, value) => {
      const n = (used.get(name) || 0) + 1;                  // two notes on the same verses: the second gets .2
      used.set(name, n);
      out.push({ annotation: { id: `${home}/a/${book}.${chapter}${name ? `.${name}` : ''}${n > 1 ? `.${n}` : ''}`, ...annotation }, value });
    };
    if (kind === 'references') {
      for (const { verse, references } of content) {
        const good = references.filter((r) => r.score >= minScore);
        report.belowScore += references.length - good.length;
        const links = good.sort((a, b) => b.score - a.score).slice(0, top).map((r) => ({ rel: 'crossReference',
          target: passage(`${r.book} ${r.chapter}:${r.verse}${r.endVerse > r.verse ? `-${r.endVerse}` : ''}`), 'x-score': r.score }));
        report.references += links.length;
        if (links.length) add(String(verse), { motivation: 'linking', category: ['gilyon:crossref/see-also'], target: passage(`${book} ${chapter}:${verse}`), links });
      }
    } else {
      const note = (name, category, ref, text) => {
        const value = html(text);
        if (!value) return;
        if (value.includes('�')) report.damaged.push(ref);       // characters lost before the publisher's copy
        add(name, { motivation: 'commenting', category: [category], target: passage(ref) }, value);
      };
      if (info.introductions && typeof introduction === 'string') note('intro', 'gilyon:note/introduction', `${book} ${chapter}`, introduction);
      for (const { number: verse, content: parts } of content) {
        if (!info.labels) { note(String(verse), info.category, `${book} ${chapter}:${verse}`, parts.join('\n')); continue; }
        for (const text of parts) {
          const at = labelled(text, book, chapter);
          if (at) last = Math.max(last, at.last);
          note(at ? at.label : String(verse), info.category, at ? at.ref : `${book} ${chapter}:${verse}`, text);
        }
      }
    }
    if (!out.length) { report.empty.push(chapter); continue; }
    const stem = `${low}${String(chapter).padStart(3, '0')}`, ref = `${book} ${chapter}${last > chapter ? `-${last}` : ''}`;
    const docId = `${root}/${stem}.gilyon.json`;
    const meta = { title: `${info.title}: ${ref}`, description, ...credit, status: 'draft',
      source: { title: info.title, url: `${sourceUrl}/${book}/${chapter}.json` },
      generator: { name: 'adapters/js/helloao.mjs (bcv-commons/gilyon)', type: 'Software', version: VERSION } };
    const entry = { path: `${stem}.gilyon.json`, id: docId, books: [book], ref, annotations: out.length,
      sha256: await put(`${stem}.gilyon.json`, { gilyon: '0.1', conformsTo: 0, id: docId, bodies: 'separate', meta, texts,
        annotations: out.map((x) => x.annotation) }) };
    if (kind === 'commentary') {
      const folder = { en: 'eng', de: 'deu', nl: 'nld' }[info.language], p = `${folder}/${stem}.gilyon-bodies.json`;
      const { title, source: origin } = meta;
      entry.bodies = { [info.language]: { path: p, id: `${root}/${p}`, entries: out.length,
        sha256: await put(p, { gilyon: '0.1', id: `${root}/${p}`, of: docId, meta: { title, language: info.language, ...credit, status: 'draft', source: origin },
          entries: out.map((x) => ({ annotation: x.annotation.id, body: [{ value: x.value, format: 'text/html' }] })) }) } };
    }
    entries.push(entry);
    report.annotations += out.length;
  }
  const manifest = { gilyon: '0.1', id: root, title: { en: `${info.title} on ${book}` }, description, ...credit, texts,
    ...(kind === 'commentary' ? { sourceLanguage: info.language, languages: { [info.language]: { dir: { en: 'eng', de: 'deu', nl: 'nld' }[info.language] } } } : {}),
    files: entries };
  await put('manifest.json', manifest);
  return { id: root, manifestUrl: `${root}/manifest.json`, manifest, files, bytes, report };
}

// ---------------------------------------------------------------- lexicon

/** Lexeme numbers of MACULA Hebrew that stand for a prefix, a suffix or a letter, or for a name, and not for
 *  the word Strong's has under that number: 0871a is the preposition "in", Strong's 871 the place Atharim.
 *  Found by comparing the lemmas of both (2026-12-15); the other lexemes lead to the right word, apart from
 *  a few rare ones. The lexicon has no entry for these. */
const NOT_STRONGS = new Set(('0001a 0001b 0871a 0871b 1886a 1886b 1886c 1886d 1886f 1886g 1886h 1886i 1886j 1930a 1952a '
  + '1958a 1958b 2004a 2050b 2050c 2050d 2967a 2967b 3509a 3509b 3509c 3509d 3509e 3561a 3641b 3654a 3807a 3807b 3807z '
  + '3820b 3963a 4993b 4993c 4996b 5089a 5105a 5105b 5204a 5204b 5892b 7578a 7969a').split(' '));

/** 'hbo:0871a', 'arc:0426', 'grc:26' -> the lexicon's entry number ('H0426', 'G0026'), or null. */
export function entryOf(lexeme) {
  const m = /^(hbo|arc|grc):(\d{1,5})([a-z]?)$/.exec(lexeme);
  if (!m || (m[1] !== 'grc' && NOT_STRONGS.has(m[2].padStart(4, '0') + m[3]))) return null;
  return (m[1] === 'grc' ? 'G' : 'H') + String(Number(m[2])).padStart(4, '0');
}

/** Convert lexicon entries.
 *  entries            {lexeme: parsed entry file}
 *  hebrewDefinitions  also give the Hebrew definitions. Off by default: they are from the abridged
 *                     Brown-Driver-Briggs of Online Bible, and STEPBible's own file says that Online Bible's
 *                     permission should be gained before they are applied in a project.
 *  -> {annotations, license, attribution, report}: one annotation per lexeme with its wording as `body`. An
 *  entry's `senses` are the source's; which of them a word has in a verse is not stated. */
export function convertLexicon({ entries, hebrewDefinitions = false }) {
  const annotations = [];
  for (const [lexeme, data] of Object.entries(entries)) {
    const e = data?.entry, id = entryOf(lexeme);
    const problems = [];
    if (data?.dataset?.licenseUrl !== LEXICON.licenseUrl) problems.push(`licence ${data?.dataset?.licenseUrl}`);
    if (!id || e?.id !== id) problems.push(`entry ${e?.id} for ${lexeme}`);
    if (!Array.isArray(e?.senses) || !e.senses.length || e.senses.some((x) => typeof x.lemma !== 'string' || typeof x.gloss !== 'string')) problems.push(`${id}: senses`);
    if (problems.length) throw new HelloaoFormatError('HelloAO lexicon files are not in the form this adapter knows', problems);
    const defined = e.language === 'greek' || hebrewDefinitions;
    const senses = e.senses.map((x) => ({ id: x.id, lemma: nfc(x.lemma), transliteration: x.transliteration || null, gloss: nfc(x.gloss) }));
    const value = e.senses.map((x) => `<p><strong>${escape(nfc(x.lemma))}</strong>${x.transliteration ? ` <em>${escape(nfc(x.transliteration))}</em>` : ''} `
      + `${escape(nfc(x.gloss))}</p>${defined && x.definition ? html(x.definition) : ''}`).join('');
    annotations.push({ id: `${HOME}/lexicon/a/${lexeme.replace(':', '.')}`, motivation: 'describing', category: ['gilyon:note/glossary'],
      target: { selector: { type: 'Lexeme', lexeme } }, body: [{ value, language: 'en', format: 'text/html' }],
      source: { entry: id, url: `${API}/d/${LEXICON.dataset}/lexicon/${id}.json`, senses } });
  }
  return { annotations, license: LEXICON.license,
    attribution: `${LEXICON.credit}; served by the Free Use Bible API (bible.helloao.org, AO Lab). Converted where it is read, by the `
      + `bcv-commons HelloAO adapter ${VERSION}${hebrewDefinitions ? '' : '; the definitions of Hebrew words are left out'}.`,
    report: { annotations: annotations.length, noEntry: [], missing: [] } };
}

// ---------------------------------------------------------------- fetching

async function getJson(url, fetcher) {                       // null where the publisher has no such file
  const res = await fetcher(url);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

const inTurns = async (items, fn, size = 8) => {             // at most `size` requests at a time
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(...await Promise.all(items.slice(i, i + size).map(fn)));
  return out;
};

/** Fetch chapters of one book and convert them; each chapter is a file of its own.
 *  chapters  [1, 2]: the chapters wanted, in the English numbering; all of the book by default. One the
 *            source has nothing on is named in `report.missing`.
 *  The other arguments are convert()'s. */
export async function load({ source, book, chapters = null, fetcher = fetch, ...options }) {
  if (!BOOKS.includes(book)) throw new Error(`no such book: ${book}`);
  const { path } = sourceOf(source);
  if (!chapters) {
    const list = await getJson(`${API}/${path}/books.json`, fetcher);
    if (!Array.isArray(list?.books)) throw new HelloaoFormatError(`${path}/books.json has no list of books`);
    const found = list.books.find((b) => b.id === book);
    const last = found ? found.lastChapterNumber ?? found.numberOfChapters : 0;
    chapters = Array.from({ length: last || 0 }, (_, i) => i + 1);
  }
  const read = await inTurns(chapters, (c) => getJson(`${API}/${path}/${book}/${c}.json`, fetcher));
  const collection = await convert({ source, book, chapters: read.filter(Boolean), ...options });
  collection.report.missing = chapters.filter((_, i) => !read[i]);
  return collection;
}

/** Fetch the dictionary notes on `lexemes` (['hbo:3068', 'grc:3056'], as Gilyon selectors and the bcv-commons
 *  word indexes name them); one small file each. A lexeme without an entry is named in `report.noEntry`. */
export async function lexicon({ lexemes, fetcher = fetch, ...options }) {
  const wanted = [...new Set(lexemes)], known = wanted.filter(entryOf);
  const read = await inTurns(known, (x) => getJson(`${API}/d/${LEXICON.dataset}/lexicon/${entryOf(x)}.json`, fetcher));
  const result = convertLexicon({ entries: Object.fromEntries(known.map((x, i) => [x, read[i]]).filter(([, d]) => d)), ...options });
  result.report.noEntry = wanted.filter((x) => !entryOf(x));
  result.report.missing = known.filter((_, i) => !read[i]);
  return result;
}

/** A read function over a converted collection (see aquifer.mjs: the same contract). */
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
