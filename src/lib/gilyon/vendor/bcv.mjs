// Vendored from bcv-commons/gilyon adapters/js/bcv.mjs at acdd8e7e03d698607053a90b241abee600056fa7
// (2026-12-14), unchanged. To update: copy the file again and change the commit here.

// bcv-commons datasets -> Gilyon, converted where they are read (Node 20+ or a browser, no dependencies).
//
// bcv-commons publishes facts about the Hebrew Bible on Hugging Face, on the MACULA word identifiers
// Gilyon uses. This module reads such a dataset where it is published and gives back a Gilyon
// collection for one book, in memory: a manifest and one annotation document per chapter, without
// body documents (spec section 16). Nothing is stored or republished.
//
//   load({ dataset, book, revisions })               fetch and convert
//   convert({ dataset, book, files, revisions })     convert what was fetched (no network)
//   reader(collection)                               a read function for a Gilyon reader
//
// Datasets, and the files each one reads:
//   speakers    who speaks which words              hebrew-speaker-layer quotations.tsv (whole Bible, 0.9 MB),
//                                                   addressees data/quotations/<BOOK>.jsonl (the speaker's entity)
//   addressees  who a speech is said to             addressees data/quotations/<BOOK>.jsonl, quotations.tsv (the
//                                                   speech's last word), entity-mentions data/entities.jsonl (lemmas)
//   entities    who or what a word refers to        entity-mentions data/mentions/<BOOK>.jsonl, data/entities.jsonl
//
// The datasets carry no English, on purpose, and neither does this module: a person is named by the
// Hebrew words that name them, by the neutral entity code of the datasets and by a Hebrew lemma. A
// reader names them in the language of the translation it shows, through that translation's word
// alignment (examples/code/*/speakers_in_edition).
//
// Unlike tools/convert_bcv_layers.py, this module has no word table: a selector carries no `check`
// or `lexemes` hints (spec 7.3: optional), and a span of more than one word is always a `Range`.
//
// The module refuses input that is not in the shape it knows (BcvFormatError).

export const VERSION = '0.2';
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

const MACULA = 'MACULA Hebrew (Clear Bible / Biblica, CC BY 4.0)';

/** The files of the datasets: repository, path ({BOOK} is the book), kind, the columns this module reads. */
export const FILES = {
  quotations: { repository: 'hebrew-speaker-layer', path: 'quotations.tsv', kind: 'tsv',
    columns: ['id', 'level', 'parent', 'speaker', 'speaker_ref', 'speaker_basis', 'speaker_id', 'speaker_name',
      'speaker_members', 'divine', 'quote_type', 'basis', 'first', 'last', 'pieces'] },
  hearers: { repository: 'addressees', path: 'data/quotations/{BOOK}.jsonl', kind: 'jsonl',
    columns: ['corpus', 'quote', 'first', 'speaker_id', 'speaker', 'addressee', 'basis', 'addressee_words', 'number',
      'number_basis', 'relation', 'around'] },
  entities: { repository: 'entity-mentions', path: 'data/entities.jsonl', kind: 'jsonl',
    columns: ['entity', 'type', 'lemmas'] },
  mentions: { repository: 'entity-mentions', path: 'data/mentions/{BOOK}.jsonl', kind: 'jsonl',
    columns: ['key', 'lang', 'entity', 'kind', 'route', 'agree'] },
};

export const DATASETS = {
  speakers: {
    title: 'Speakers and quotations', repository: 'hebrew-speaker-layer', needs: ['quotations'], optional: ['hearers'],
    license: 'CC-BY-4.0',
    attribution: `Hebrew Bible Speaker Layer, bcv-commons, CC BY 4.0, ${HF}/hebrew-speaker-layer. It builds on MACULA `
      + 'Quotation and Speaker Data, © 2023 by Clear Bible, Inc, CC BY 4.0, https://github.com/Clear-Bible/speaker-quotations/, '
      + `with character data of Glyssen (SIL and Faith Comes By Hearing, MIT), and on ${MACULA}. The speaker's entity `
      + `code is from Addressees, bcv-commons, ${HF}/addressees.`,
  },
  addressees: {
    title: 'Addressees of the speeches', repository: 'addressees', needs: ['hearers', 'quotations'], optional: ['entities'],
    license: 'CC-BY-SA-4.0',
    attribution: `Addressees, bcv-commons, CC BY-SA 4.0, ${HF}/addressees. Built from ${MACULA}, ACAI Biblical Entity `
      + 'Data (Mission Mutual, CC BY-SA 4.0, github.com/BibleAquifer/ACAI) and the bcv-commons speaker layers. Lemmas of '
      + `entities from Entity mentions, bcv-commons, ${HF}/entity-mentions.`,
  },
  entities: {
    title: 'Entity mentions', repository: 'entity-mentions', needs: ['mentions', 'entities'], optional: [],
    license: 'CC-BY-SA-4.0',
    attribution: `Entity Mentions, bcv-commons, CC BY-SA 4.0, ${HF}/entity-mentions. Built from ACAI Biblical Entity `
      + `Data, © Mission Mutual / BiblioNexus, CC BY-SA 4.0, github.com/BibleAquifer/ACAI, and ${MACULA}.`,
  },
};

/** The source's entity types as Gilyon categories (as in the converted collections). */
const TYPES = { person: 'gilyon:entity/person', place: 'gilyon:entity/place', group: 'gilyon:entity/group',
  deity: 'acai:deity', fauna: 'acai:fauna', flora: 'acai:flora', realia: 'acai:realia' };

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

/** Rows of a JSON Lines file. */
export function jsonl(text) {
  const rows = text.split(/\r?\n/).filter((l) => l.trim()).map((l, i) => {
    try { return JSON.parse(l); } catch { throw new BcvFormatError(`line ${i + 1} is not JSON`); }
  });
  return { head: rows.length ? Object.keys(rows[0]) : [], rows };
}

function parse(name, text) {
  const spec = FILES[name];
  const { head, rows } = spec.kind === 'tsv' ? tsv(text) : jsonl(text);
  const lacking = spec.columns.filter((c) => !head.includes(c));
  if (rows.length && lacking.length) {
    throw new BcvFormatError(`${spec.repository}/${spec.path} is not in the form this adapter knows`, lacking.map((c) => `no column ${c}`));
  }
  return rows;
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

/** A target on the words from `first` to `last`; the verse, unresolved, where the keys cannot be read. */
function spanTarget(book, prefix, first, last, method, report) {
  if (KEY.test(first) && KEY.test(last) && last.startsWith(prefix) && first <= last) {
    return { text: 'heb', selector: span(book, first, last), anchoring: { status: 'derived', method } };
  }
  report.unresolved += 1;
  return { text: 'heb', selector: { type: 'Passage', ref: reference(book, first) }, anchoring: { status: 'unresolved', detail: 'UNKNOWN_WORD' } };
}

const inBook = (keys, prefix) => keys.length && keys.every((k) => KEY.test(k) && k.startsWith(prefix));
const split = (s) => (s || '').split(/[\s,]+/).filter(Boolean);

/** A language map from an entity's lemma list (`he:`, `arc:`, `el:` + lemma): the first Hebrew or Aramaic. */
function lemmaLabel(lemmas) {
  for (const [tag, lang] of [['he:', 'hbo'], ['arc:', 'arc']]) {
    for (const lemma of lemmas || []) if (lemma.startsWith(tag)) return { [lang]: nfc(lemma.slice(tag.length)) };
  }
  return null;
}

function entityLink(rel, code, entities) {
  const label = lemmaLabel(entities?.get(code)?.lemmas);
  return { rel, entity: 'bcv-entity:' + code, ...(label ? { label } : {}) };
}

// ---------------------------------------------------------------- the datasets

function speakers({ book, prefix, home, files }) {
  const method = `${HF}/hebrew-speaker-layer`;
  const report = { annotations: 0, named: 0, far: 0, unresolved: 0, entities: 0 };
  const entityOf = new Map((files.hearers || []).filter((r) => r.speaker && !r.speaker.startsWith('lemma:'))
    .map((r) => [r.quote, r.speaker]));
  const out = [];
  for (const r of files.quotations) {
    if (!r.first.startsWith(prefix)) continue;
    const ann = { id: `${home}/a/${r.id}`, motivation: 'classifying', category: ['gilyon:discourse/quotation'],
      target: spanTarget(book, prefix, r.first, r.last, method, report) };
    const links = [];
    const name = r.speaker ? { hbo: nfc(r.speaker) } : null;
    const refs = split(r.speaker_ref);
    if (refs.length) {
      if (inBook(refs, prefix)) {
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
    if (entityOf.has(r.id)) {
      links.push({ rel: 'speaker', entity: 'bcv-entity:' + entityOf.get(r.id) });
      report.entities += 1;
    }
    if (links.length) ann.links = links;
    const src = { quotation: r.id, level: Number(r.level), found: r.basis };
    if (r.parent) src.parent = r.parent;
    if (r.speaker_basis) src.speakerBasis = r.speaker_basis;
    if (r.quote_type) src.quoteType = r.quote_type;
    if (r.divine === 'Y') src.divine = true;
    if (r.speaker_members) src.members = split(r.speaker_members).map((x) => 'bcv-speaker:' + x);
    if (r.pieces !== '' && r.pieces !== '1') src.pieces = Number(r.pieces);
    ann.source = src;
    out.push({ first: r.first, annotation: ann });
    report.annotations += 1;
  }
  const description = `Who speaks which words in ${NAMES[book]}: every quotation of the Hebrew Bible Speaker Layer, `
    + 'converted to Gilyon where it is read; this collection is not stored or published by anyone. Each annotation is '
    + 'one quotation, on the Hebrew words from its first to its last, by the source\'s own MACULA identifiers. The '
    + 'speaker is in `links`: the words of the text that name the speaker, with the Hebrew lemmas as label; the '
    + 'speaker layer\'s identifier of the person or group, the same in every quotation they speak; and the entity code '
    + 'the Addressees dataset gives the speaker (`bcv-entity:`, as in the Addressees and Entity mentions datasets). '
    + '`source.level`, `source.parent`, `source.found`, `source.speakerBasis`, `source.quoteType` and `source.divine` '
    + 'are the source\'s own values. Anchoring is `derived`: the source starts from the quotation marks of English '
    + 'translations, carried to the Hebrew words through a word alignment; no person has confirmed the spans. Changes '
    + 'from the original: the source\'s other tables are not included; a link to the speaker\'s words is left out '
    + 'where those words are in another book; the entity code is added from the Addressees dataset.';
  return { out, report, description };
}

function addressees({ book, prefix, home, files }) {
  const method = `${HF}/hebrew-speaker-layer`;
  const report = { annotations: 0, unresolved: 0, unknown: [], 'an entity': 0, 'a common noun, by its word': 0 };
  const last = new Map(files.quotations.map((r) => [r.id, r.last]));
  const entities = files.entities ? new Map(files.entities.map((e) => [e.entity, e])) : null;
  const out = [];
  for (const r of files.hearers) {
    if (r.corpus !== 'hbo' || !r.first.startsWith(prefix) || !r.addressee) continue;
    if (!last.has(r.quote)) { report.unknown.push(r.quote); continue; }   // a quotation the speaker layer read lacks
    const links = [];
    const keys = split(r.addressee_words);
    if (inBook(keys, prefix)) {
      links.push({ rel: 'addressee', target: { text: 'heb', selector: these(book, keys), anchoring: { status: 'authored' } } });
    }
    const src = { quotation: r.quote, basis: r.basis };
    if (r.addressee.startsWith('lemma:')) {
      src.addressee = r.addressee;
      report['a common noun, by its word'] += 1;
      if (!links.length) continue;
    } else {
      links.push(entityLink('addressee', r.addressee, entities));
      report['an entity'] += 1;
    }
    if (r.speaker && !r.speaker.startsWith('lemma:')) links.push(entityLink('speaker', r.speaker, entities));
    for (const [k, col] of [['number', 'number'], ['numberBasis', 'number_basis'], ['relation', 'relation'], ['around', 'around']]) {
      if (r[col]) src[k] = r[col];
    }
    out.push({ first: r.first, annotation: { id: `${home}/a/${r.quote}`, motivation: 'identifying',
      category: ['gilyon:discourse/addressee'], target: spanTarget(book, prefix, r.first, last.get(r.quote), method, report),
      links, source: src } });
    report.annotations += 1;
  }
  const description = `Who each speech in ${NAMES[book]} is said to: the quotations of the bcv-commons Addressees `
    + 'dataset that have a hearer, converted to Gilyon where they are read; this collection is not stored or published by '
    + 'anyone. Each annotation is on the words of one quotation of the Hebrew Bible Speaker Layer (the same last part of '
    + 'the identifier as in the speakers collection of this adapter). `links` name the hearer (`addressee`): the words of '
    + 'the text that name the hearer, where the clause introducing the speech has them, and the hearer\'s entity code; '
    + 'and the speaker\'s entity code (`speaker`); an entity has a Hebrew lemma as its label where the Entity mentions '
    + 'dataset gives one. `source.basis` says how the hearer was found: `inquit`, `second_person`, `turn`, `messenger`. '
    + '`source.number`, `source.relation` and `source.around` are the source\'s own values; `source.addressee` is the lemma '
    + 'of a hearer that is no entity (`lemma:<number>`). The source states that nothing was checked by hand. Not '
    + 'included: quotations without a hearer, the second-person check on its own, and the table of persons.';
  return { out, report, description };
}

function entityMentions({ book, prefix, home, files }) {
  const report = { annotations: 0, unknown: [], kinds: {} };
  const entities = new Map(files.entities.map((e) => [e.entity, e]));
  const out = [];
  for (const m of files.mentions) {
    if (m.lang !== 'hbo' || !m.key.startsWith(prefix) || !KEY.test(m.key)) continue;
    const e = entities.get(m.entity);
    if (!e || !TYPES[e.type]) { report.unknown.push(m.entity); continue; }
    out.push({ first: m.key, annotation: { id: `${home}/a/o${m.key}.${m.entity}`, motivation: 'identifying',
      category: [TYPES[e.type]],
      target: { text: 'heb', selector: { type: 'Words', ref: reference(book, m.key), words: ['o' + m.key] }, anchoring: { status: 'authored' } },
      links: [entityLink('denotes', m.entity, entities)],
      source: { kind: m.kind, route: m.route, agree: m.agree } } });
    report.kinds[m.kind] = (report.kinds[m.kind] || 0) + 1;
    report.annotations += 1;
  }
  const description = `Who or what the words of ${NAMES[book]} refer to: the bcv-commons Entity Mentions dataset, `
    + 'converted to Gilyon where it is read; this collection is not stored or published by anyone. Each annotation is one '
    + 'row of the source: one Hebrew word, by its MACULA identifier, and one entity (a person, place, group, deity, '
    + 'object, plant or animal). `source.kind` says what the word is: `explicit` (a name or noun), `pronominal` (a '
    + 'pronoun or pronoun suffix), `subject` (a verb whose implied subject the entity is), `other`. `source.route` says '
    + 'where the link comes from: `acai`, `chain` (MACULA\'s reference from the word) or `acai+chain`. `source.agree` is '
    + '`differs` where the two routes name different entities: the word then has one annotation for each, and neither is '
    + 'preferred. The entity is in `links` by its neutral code (`bcv-entity:`), with a Hebrew lemma as the label where '
    + 'the source has one. Not included: the table of kinship.';
  return { out, report, description };
}

const BUILD = { speakers, addressees, entities: entityMentions };

function lastChapter(ref) {
  const [start, end = ''] = ref.split(' ')[1].split('-');
  return Number((end.includes(':') ? end : start).split(':')[0]);
}

/** Convert one book of a dataset.
 *  dataset    'speakers', 'addressees' or 'entities'.
 *  book       'JOS'.
 *  files      {quotations, hearers, entities, mentions}: the text of each file the dataset reads, as published
 *             (see DATASETS[dataset].needs and .optional); `text` is short for `files.quotations`.
 *  revisions  {repository: revision} the files were read at, for the record (default 'main').
 *  -> collection {id, manifestUrl, manifest, files: Map(path -> object), bytes: Map(path -> Uint8Array), report} */
export async function convert({ dataset, book, files = {}, text = null, revisions = {} }) {
  const info = DATASETS[dataset];
  if (!info) throw new Error(`unknown dataset ${dataset}: one of ${Object.keys(DATASETS).join(', ')}`);
  if (!BOOKS.includes(book)) throw new Error(`no such book of the Hebrew Bible: ${book}`);
  const texts = { ...files, ...(text !== null ? { quotations: text } : {}) };
  const rows = {};
  for (const name of [...info.needs, ...info.optional]) {
    if (texts[name] == null) {
      if (info.needs.includes(name)) throw new Error(`${dataset} needs ${FILES[name].repository}/${FILES[name].path}`);
      continue;
    }
    rows[name] = parse(name, texts[name]);
  }
  if (rows.quotations) {
    const bad = rows.quotations.filter((r) => !r.id || !KEY.test(r.first)).map((r) => `row ${r.id || '?'}: first ${r.first}`);
    if (bad.length) throw new BcvFormatError('quotations.tsv has rows this adapter cannot read', bad);
  }

  const prefix = String(BOOKS.indexOf(book) + 1).padStart(2, '0');
  const home = `${HOME}/${info.repository}`, root = `${home}/${book}`, low = book.toLowerCase();
  const { out, report, description: what } = BUILD[dataset]({ book, prefix, home, files: rows });
  const read = [...new Set([...info.needs, ...info.optional].filter((n) => rows[n]).map((n) => FILES[n].repository))];
  const sources = read.map((repo) => `${HF}/${repo}/tree/${revisions[repo] || 'main'}`);
  const description = `${what} Read from ${sources.join(', ')}.`;
  const credit = { license: info.license,
    attribution: `${info.attribution} Converted to Gilyon where it is read, by the bcv-commons adapter ${VERSION}; `
      + 'changes are listed in the description.' };

  const chapters = new Map();
  for (const x of out) {
    const c = Number(x.first.slice(2, 5));
    if (!chapters.has(c)) chapters.set(c, []);
    chapters.get(c).push(x);
  }
  const result = new Map(), bytes = new Map(), entries = [];
  const put = async (path, obj) => { const b = serialise(obj); result.set(path, obj); bytes.set(path, b); return sha256(b); };
  for (const chapter of [...chapters.keys()].sort((a, b) => a - b)) {
    const list = chapters.get(chapter).sort((a, b) => (a.first < b.first ? -1 : a.first > b.first ? 1
      : a.annotation.id < b.annotation.id ? -1 : 1)).map((x) => x.annotation);
    const stem = `${low}${String(chapter).padStart(3, '0')}`;
    const lastC = Math.max(...list.map((a) => lastChapter(a.target.selector.ref)));
    const ref = lastC > chapter ? `${book} ${chapter}-${lastC}` : `${book} ${chapter}`;
    const docId = `${root}/${stem}.gilyon.json`;
    const doc = { gilyon: '0.1', conformsTo: 1, id: docId, bodies: 'separate',
      meta: { title: `${info.title} in ${book} ${chapter}`, description, ...credit, status: 'draft',
        source: { title: `bcv-commons/${info.repository}`, url: sources[0] },
        generator: { name: 'adapters/js/bcv.mjs (bcv-commons/gilyon)', type: 'Software', version: VERSION } },
      texts: TEXTS, annotations: list };
    entries.push({ path: `${stem}.gilyon.json`, id: docId, books: [book], ref, annotations: list.length,
      sha256: await put(`${stem}.gilyon.json`, doc) });
  }
  const manifest = { gilyon: '0.1', id: root, title: { en: `${info.title} in ${NAMES[book]}` }, description, ...credit,
    texts: TEXTS, files: entries };
  await put('manifest.json', manifest);
  return { id: root, manifestUrl: `${root}/manifest.json`, manifest, files: result, bytes, report };
}

// ---------------------------------------------------------------- fetching

/** The address of a dataset file on Hugging Face. */
export function fileUrl(name, book, revision = 'main') {
  const spec = FILES[name];
  return `${HF}/${spec.repository}/resolve/${revision}/${spec.path.replace('{BOOK}', book)}`;
}

/** Fetch one book of a dataset from Hugging Face and convert it.
 *  revisions  {repository: revision}: 'main' (the default) for the latest, or a commit to pin what is read.
 *  An optional file that cannot be fetched is left out and named in `report.missing`. */
export async function load({ dataset, book, revisions = {}, fetcher = fetch }) {
  const info = DATASETS[dataset];
  if (!info) throw new Error(`unknown dataset ${dataset}: one of ${Object.keys(DATASETS).join(', ')}`);
  const files = {}, missing = [];
  await Promise.all([...info.needs, ...info.optional].map(async (name) => {
    const url = fileUrl(name, book, revisions[FILES[name].repository] || 'main');
    const res = await fetcher(url).catch((e) => ({ ok: false, status: e.message }));
    if (res.ok) files[name] = await res.text();
    else if (info.needs.includes(name)) throw new Error(`${url}: HTTP ${res.status}`);
    else missing.push(url);
  }));
  const collection = await convert({ dataset, book, files, revisions });
  collection.report.missing = missing;
  return collection;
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
