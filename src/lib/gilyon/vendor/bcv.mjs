// Vendored from bcv-commons/gilyon adapters/js/bcv.mjs at 298bf15945846ce42a382aae9f3939e9463fd852
// (2026-12-14), unchanged. To update: copy the file again and change the commit here.

// bcv-commons datasets -> Gilyon, converted where they are read (Node 20+ or a browser, no dependencies).
//
// bcv-commons publishes facts about the Hebrew Bible on Hugging Face, on the MACULA word identifiers
// Gilyon uses. This module reads such a dataset where it is published and gives back a Gilyon
// collection for one book, in memory: a manifest and one annotation document per chapter, without
// body documents (spec section 16). Nothing is stored or republished.
//
//   load({ dataset, book, revision })                fetch and convert
//   convert({ dataset, book, text, revision })       convert what was fetched (no network)
//   reader(collection)                               a read function for a Gilyon reader
//
// Datasets known so far:
//   speakers   bcv-commons/hebrew-speaker-layer, quotations.tsv   who speaks which words   CC BY 4.0
//
// The datasets carry no English, on purpose, and neither does this module: a speaker is named by
// the Hebrew words that name them and by the speaker layer's identifier. A reader names them in the
// language of the translation it shows, through that translation's word alignment
// (examples/code/*/speakers_in_edition).
//
// Unlike tools/convert_bcv_layers.py, this module has no word table: a selector carries no `check`
// or `lexemes` hints (spec 7.3: optional), and a span of more than one word is always a `Range`.
//
// The module refuses input that is not in the shape it knows (BcvFormatError).

export const VERSION = '0.1';
export const HF = 'https://huggingface.co/datasets/bcv-commons';
export const HOME = 'https://gilyon.org/adapted/bcv';      // identifiers only; nothing is served there

const BOOKS = ('GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM '
  + 'EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL').split(' ');
const NAMES = { GEN: 'Genesis', EXO: 'Exodus', LEV: 'Leviticus', NUM: 'Numbers', DEU: 'Deuteronomy', JOS: 'Joshua',
  JDG: 'Judges', RUT: 'Ruth', '1SA': '1 Samuel', '2SA': '2 Samuel', '1KI': '1 Kings', '2KI': '2 Kings',
  '1CH': '1 Chronicles', '2CH': '2 Chronicles', EZR: 'Ezra', NEH: 'Nehemiah', EST: 'Esther', JOB: 'Job', PSA: 'Psalms',
  PRO: 'Proverbs', ECC: 'Ecclesiastes', SNG: 'Song of Songs', ISA: 'Isaiah', JER: 'Jeremiah', LAM: 'Lamentations',
  EZK: 'Ezekiel', DAN: 'Daniel', HOS: 'Hosea', JOL: 'Joel', AMO: 'Amos', OBA: 'Obadiah', JON: 'Jonah', MIC: 'Micah',
  NAM: 'Nahum', HAB: 'Habakkuk', ZEP: 'Zephaniah', HAG: 'Haggai', ZEC: 'Zechariah', MAL: 'Malachi' };

/** The pinned Hebrew text of the MACULA word identifiers (as in the converted collections). */
export const TEXTS = { heb: { role: 'base', edition: 'WLCM', release: '26.04.13',
  revision: '47db250bd55d0d8577f2a94fba114ef16c35b23c' } };

export const DATASETS = {
  speakers: {
    repository: 'hebrew-speaker-layer', file: 'quotations.tsv', title: 'Speakers and quotations',
    license: 'CC-BY-4.0',
    attribution: 'Hebrew Bible Speaker Layer, bcv-commons, CC BY 4.0, ' + HF + '/hebrew-speaker-layer. It builds on '
      + 'MACULA Quotation and Speaker Data, © 2023 by Clear Bible, Inc, CC BY 4.0, '
      + 'https://github.com/Clear-Bible/speaker-quotations/, with character data of Glyssen (SIL and Faith Comes By '
      + 'Hearing, MIT), and on MACULA Hebrew (Clear Bible / Biblica, CC BY 4.0).',
    columns: ['id', 'level', 'parent', 'speaker', 'speaker_ref', 'speaker_basis', 'speaker_id', 'speaker_name',
      'speaker_members', 'divine', 'quote_type', 'basis', 'first', 'last', 'pieces'],
  },
};

export class BcvFormatError extends Error {
  constructor(message, problems = []) {
    super(`${message}${problems.length ? ': ' + problems.slice(0, 5).join('; ') : ''}`);
    this.name = 'BcvFormatError';
    this.problems = problems;
  }
}

// ---------------------------------------------------------------- small tools

const nfc = (s) => s.normalize('NFC');
const KEY = /^\d{12}$/;                                      // a MACULA Hebrew word key: book chapter verse word part

export async function sha256(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const serialise = (obj) => new TextEncoder().encode(JSON.stringify(obj, null, 1) + '\n');

/** Rows of a tab-separated file whose comment lines start with '#'. */
export function tsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l && !l.startsWith('#'));
  const head = lines.shift()?.split('\t') || [];
  return { head, rows: lines.map((l) => { const c = l.split('\t'); return Object.fromEntries(head.map((h, i) => [h, c[i] ?? ''])); }) };
}

const place = (key) => [Number(key.slice(2, 5)), Number(key.slice(5, 8))];

/** 'JOS 20:2-6' for the words from `first` to `last` (bare keys). */
export function reference(book, first, last = first) {
  const [c1, v1] = place(first), [c2, v2] = place(last);
  if (c1 === c2 && v1 === v2) return `${book} ${c1}:${v1}`;
  return c1 === c2 ? `${book} ${c1}:${v1}-${v2}` : `${book} ${c1}:${v1}-${c2}:${v2}`;
}

function span(book, first, last) {
  if (first === last) return { type: 'Words', ref: reference(book, first), words: ['o' + first] };
  return { type: 'Range', ref: reference(book, first, last), first: 'o' + first, last: 'o' + last };
}

function these(book, keys) {
  const sorted = [...new Set(keys)].sort();
  return { type: 'Words', ref: reference(book, sorted[0], sorted.at(-1)), words: sorted.map((k) => 'o' + k) };
}

// ---------------------------------------------------------------- conversion

function speakers(book, rows, home, method) {
  const prefix = String(BOOKS.indexOf(book) + 1).padStart(2, '0');
  const report = { annotations: 0, named: 0, far: 0, unresolved: 0 };
  const out = [];
  for (const r of rows) {
    if (!r.first.startsWith(prefix)) continue;
    const ok = KEY.test(r.first) && KEY.test(r.last) && r.last.startsWith(prefix) && r.first <= r.last;
    const target = ok
      ? { text: 'heb', selector: span(book, r.first, r.last), anchoring: { status: 'derived', method } }
      : { text: 'heb', selector: { type: 'Passage', ref: reference(book, r.first) },
        anchoring: { status: 'unresolved', detail: 'UNKNOWN_WORD' } };
    if (!ok) report.unresolved += 1;
    const ann = { id: `${home}/a/${r.id}`, motivation: 'classifying', category: ['gilyon:discourse/quotation'], target };
    const links = [];
    const name = r.speaker ? { hbo: nfc(r.speaker) } : null;
    const refs = r.speaker_ref.split(/\s+/).filter(Boolean);
    if (refs.length) {
      if (refs.every((k) => KEY.test(k) && k.startsWith(prefix))) {
        links.push({ rel: 'speaker', target: { text: 'heb', selector: these(book, refs), anchoring: { status: 'authored' } },
          ...(name ? { label: name } : {}) });
        report.named += 1;
      } else {
        report.far += 1;                                     // the naming words are in another book
      }
    }
    if (r.speaker_id) {
      const proper = r.speaker_name ? { hbo: nfc(r.speaker_name) } : name;
      links.push({ rel: 'speaker', entity: 'bcv-speaker:' + r.speaker_id, ...(proper ? { label: proper } : {}) });
    }
    if (links.length) ann.links = links;
    const src = { quotation: r.id, level: Number(r.level), found: r.basis };
    if (r.parent) src.parent = r.parent;
    if (r.speaker_basis) src.speakerBasis = r.speaker_basis;
    if (r.quote_type) src.quoteType = r.quote_type;
    if (r.divine === 'Y') src.divine = true;
    if (r.speaker_members) src.members = r.speaker_members.split(/\s+/).filter(Boolean).map((x) => 'bcv-speaker:' + x);
    if (r.pieces !== '' && r.pieces !== '1') src.pieces = Number(r.pieces);
    ann.source = src;
    out.push({ first: r.first, annotation: ann });
    report.annotations += 1;
  }
  return { out, report };
}

const DESCRIPTION = {
  speakers: (book, url) => `Who speaks which words in ${NAMES[book]}: every quotation of the Hebrew Bible `
    + `Speaker Layer, read from ${url} and converted to Gilyon where it is read; this collection is not stored or `
    + 'published by anyone. Each annotation is one quotation, on the Hebrew words from its first to its last, by the '
    + 'source\'s own MACULA identifiers. The speaker is in `links`: the words of the text that name the speaker, with '
    + 'the Hebrew lemmas as label, and the speaker layer\'s identifier of the person or group, the same in every '
    + 'quotation they speak. `source.level`, `source.parent`, `source.found`, `source.speakerBasis`, '
    + '`source.quoteType` and `source.divine` are the source\'s own values. Anchoring is `derived`: the source starts '
    + 'from the quotation marks of English translations, carried to the Hebrew words through a word alignment; no '
    + 'person has confirmed the spans. Changes from the original: the source\'s other tables are not included; a '
    + 'link to the speaker\'s words is left out where those words are in another book; no labels are added.',
};

/** Convert one book of a dataset.
 *  dataset   'speakers'.
 *  book      'JOS'.
 *  text      the dataset file's text, as published.
 *  revision  the revision it was read at, for the record ('main').
 *  -> collection {id, manifestUrl, manifest, files: Map(path -> object), bytes: Map(path -> Uint8Array), report} */
export async function convert({ dataset, book, text, revision = 'main' }) {
  const info = DATASETS[dataset];
  if (!info) throw new Error(`unknown dataset ${dataset}: one of ${Object.keys(DATASETS).join(', ')}`);
  if (!BOOKS.includes(book)) throw new Error(`no such book of the Hebrew Bible: ${book}`);
  const { head, rows } = tsv(text);
  const lacking = info.columns.filter((c) => !head.includes(c));
  if (lacking.length) throw new BcvFormatError(`${info.file} is not in the form this adapter knows`, lacking.map((c) => `no column ${c}`));
  const problems = rows.filter((r) => !r.id || !KEY.test(r.first)).map((r) => `row ${r.id || '?'}: first ${r.first}`);
  if (problems.length) throw new BcvFormatError(`${info.file} has rows this adapter cannot read`, problems);

  const home = `${HOME}/${info.repository}`, root = `${home}/${book}`, low = book.toLowerCase();
  const method = `${HF}/${info.repository}`, url = `${method}/tree/${revision}`;
  const { out, report } = speakers(book, rows, home, method);
  const description = DESCRIPTION[dataset](book, url);
  const credit = { license: info.license,
    attribution: `${info.attribution} Converted to Gilyon where it is read, by the bcv-commons adapter ${VERSION}; `
      + 'changes are listed in the description.' };

  const chapters = new Map();
  for (const x of out) {
    const c = Number(x.first.slice(2, 5));
    if (!chapters.has(c)) chapters.set(c, []);
    chapters.get(c).push(x);
  }
  const files = new Map(), bytes = new Map(), entries = [];
  const put = async (path, obj) => { const b = serialise(obj); files.set(path, obj); bytes.set(path, b); return sha256(b); };
  for (const chapter of [...chapters.keys()].sort((a, b) => a - b)) {
    const list = chapters.get(chapter).sort((a, b) => (a.first < b.first ? -1 : a.first > b.first ? 1
      : a.annotation.id < b.annotation.id ? -1 : 1)).map((x) => x.annotation);
    const stem = `${low}${String(chapter).padStart(3, '0')}`;
    const last = Math.max(...list.map((a) => lastChapter(a.target.selector.ref)));
    const ref = last > chapter ? `${book} ${chapter}-${last}` : `${book} ${chapter}`;
    const docId = `${root}/${stem}.gilyon.json`;
    const doc = { gilyon: '0.1', conformsTo: 1, id: docId, bodies: 'separate',
      meta: { title: `${info.title} in ${book} ${chapter}`, description, ...credit, status: 'draft',
        source: { title: 'Hebrew Bible Speaker Layer', url },
        generator: { name: 'adapters/js/bcv.mjs (bcv-commons/gilyon)', type: 'Software', version: VERSION } },
      texts: TEXTS, annotations: list };
    entries.push({ path: `${stem}.gilyon.json`, id: docId, books: [book], ref, annotations: list.length,
      sha256: await put(`${stem}.gilyon.json`, doc) });
  }
  const manifest = { gilyon: '0.1', id: root, title: { en: `${info.title} in ${NAMES[book]}` }, description, ...credit,
    texts: TEXTS, files: entries };
  await put('manifest.json', manifest);
  return { id: root, manifestUrl: `${root}/manifest.json`, manifest, files, bytes, report };
}

function lastChapter(ref) {
  const [start, end = ''] = ref.split(' ')[1].split('-');
  return Number((end.includes(':') ? end : start).split(':')[0]);
}

// ---------------------------------------------------------------- fetching

/** Fetch one book of a dataset from Hugging Face and convert it.
 *  revision  'main' for the latest, or a commit to pin what is read. */
export async function load({ dataset, book, revision = 'main', fetcher = fetch }) {
  const info = DATASETS[dataset];
  if (!info) throw new Error(`unknown dataset ${dataset}: one of ${Object.keys(DATASETS).join(', ')}`);
  const url = `${HF}/${info.repository}/resolve/${revision}/${info.file}`;
  const res = await fetcher(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return convert({ dataset, book, text: await res.text(), revision });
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
