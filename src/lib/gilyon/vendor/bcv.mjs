// Vendored from bcv-commons/gilyon adapters/js/bcv.mjs at e21642b0cfa61fba7d2f2e6b600b5560ca15e077
// (2026-12-15), unchanged. To update: copy the file again and change the commit here.

// bcv-commons datasets -> Gilyon, converted where they are read (Node 20+ or a browser, no dependencies).
//
// bcv-commons publishes facts about the Bible on Hugging Face, on the MACULA word identifiers Gilyon
// uses. This module reads such a dataset where it is published and gives back a Gilyon collection for
// one book, in memory: a manifest and one annotation document per chapter, without body documents
// (spec section 16). Nothing is stored or republished.
//
//   load({ dataset, book, revisions })               fetch and convert
//   convert({ dataset, book, files, revisions })     convert what was fetched (no network)
//   reader(collection)                               a read function for a Gilyon reader
//
// Datasets, and the files each one reads (all per book, except the table of entities):
//   speakers    who speaks which words              hebrew-speaker-layer quotations/<BOOK>.jsonl, or for the New
//                                                   Testament greek-nt-clause-layout data/quotations/<BOOK>.jsonl;
//                                                   addressees data/quotations/<BOOK>.jsonl (the speaker's entity) and
//                                                   entity-mentions data/mentions/<BOOK>.jsonl (which naming words
//                                                   are pronouns), both optional
//   addressees  who a speech is said to             addressees data/quotations/<BOOK>.jsonl, the speeches' file of the
//                                                   book (the speech's last word); entity-mentions data/entities.jsonl
//                                                   (lemmas, and which entities have a name), optional
//   entities    who or what a word refers to        entity-mentions data/mentions/<BOOK>.jsonl, data/entities.jsonl
//   facts       facts about passages: voice, force, passage-facts data/<BOOK>.jsonl (CC BY-SA 4.0) and sources.tsv
//               sections, forms, notes ...
//   facts-cc-by the same, only the facts of sources passage-facts data-cc-by/<BOOK>.jsonl (CC BY 4.0) and sources.tsv
//               that are not share-alike
//
// All cover the Hebrew Bible and the Greek New Testament.
//
// A file is fetched once per fetcher and kept in memory: entities.jsonl, which every book reads, and the
// files of the last books read (a book's speeches are read by both speakers and addressees). clearCache()
// lets them go.
//
// The datasets carry no English, on purpose, and neither does this module: a person is named by the
// words that name them, by the neutral entity code of the datasets and by a Hebrew or Greek lemma. A
// reader names them in the language of the translation it shows, through that translation's word
// alignment (examples/code/*/speakers_in_edition). Two marks help it choose:
//   x-named: true           on a person's identifier or entity code where the person has a proper name (the
//                           speaker layer's `speaker_name`; for a hearer, Entity mentions' `proper`): prefer
//                           the person's name to the words at the speech ('Rahab' rather than 'the woman');
//   x-kind                  on a link to words, how they refer to the person in Entity mentions: 'explicit'
//                           (a name or noun), 'pronominal' (a pronoun or pronoun suffix: 'to her') or
//                           'subject' (a verb whose implied subject the person is). Only 'explicit' words
//                           should be shown as a name.
//
// A link to the words that name a speaker carries their lexemes (`lexemes`, spec 7.3), as the speaker
// layers give them, so a reader can name the speaker in its own language through lexeme-alignments.
// Unlike tools/convert_bcv_layers.py, this module has no word table: no selector carries a `check`
// hint, and a span of more than one word is always a `Range`.
//
// The module refuses input that is not in the shape it knows (BcvFormatError).

export const VERSION = '0.6';
export const HF = 'https://huggingface.co/datasets/bcv-commons';
export const HOME = 'https://gilyon.org/adapted/bcv';      // identifiers only; nothing is served there

const OT = ('GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM '
  + 'EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL').split(' ');
const NT = ('MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN '
  + 'JUD REV').split(' ');
const NAMES = { GEN: 'Genesis', EXO: 'Exodus', LEV: 'Leviticus', NUM: 'Numbers', DEU: 'Deuteronomy', JOS: 'Joshua',
  JDG: 'Judges', RUT: 'Ruth', '1SA': '1 Samuel', '2SA': '2 Samuel', '1KI': '1 Kings', '2KI': '2 Kings',
  '1CH': '1 Chronicles', '2CH': '2 Chronicles', EZR: 'Ezra', NEH: 'Nehemiah', EST: 'Esther', JOB: 'Job', PSA: 'Psalms',
  PRO: 'Proverbs', ECC: 'Ecclesiastes', SNG: 'Song of Songs', ISA: 'Isaiah', JER: 'Jeremiah', LAM: 'Lamentations',
  EZK: 'Ezekiel', DAN: 'Daniel', HOS: 'Hosea', JOL: 'Joel', AMO: 'Amos', OBA: 'Obadiah', JON: 'Jonah', MIC: 'Micah',
  NAM: 'Nahum', HAB: 'Habakkuk', ZEP: 'Zephaniah', HAG: 'Haggai', ZEC: 'Zechariah', MAL: 'Malachi',
  MAT: 'Matthew', MRK: 'Mark', LUK: 'Luke', JHN: 'John', ACT: 'Acts', ROM: 'Romans', '1CO': '1 Corinthians',
  '2CO': '2 Corinthians', GAL: 'Galatians', EPH: 'Ephesians', PHP: 'Philippians', COL: 'Colossians',
  '1TH': '1 Thessalonians', '2TH': '2 Thessalonians', '1TI': '1 Timothy', '2TI': '2 Timothy', TIT: 'Titus',
  PHM: 'Philemon', HEB: 'Hebrews', JAS: 'James', '1PE': '1 Peter', '2PE': '2 Peter', '1JN': '1 John', '2JN': '2 John',
  '3JN': '3 John', JUD: 'Jude', REV: 'Revelation' };

/** The pinned base texts of the MACULA word identifiers (registries/base-texts.json). */
export const TEXTS = {
  heb: { role: 'base', edition: 'WLCM', release: '26.04.13', revision: '47db250bd55d0d8577f2a94fba114ef16c35b23c' },
  grc: { role: 'base', edition: 'N1904', release: '24.06.17' },
};

/** What differs between the two testaments: the corpus of the datasets, the text, the word identifiers. */
function corpus(book) {
  const ot = OT.indexOf(book), nt = NT.indexOf(book);
  if (ot >= 0) return { lang: 'hbo', text: 'heb', p: 'o', key: /^\d{12}$/, prefix: String(ot + 1).padStart(2, '0'), script: 'Hebrew' };
  if (nt >= 0) return { lang: 'grc', text: 'grc', p: 'n', key: /^\d{11}$/, prefix: String(nt + 40), script: 'Greek' };
  return null;
}

const MACULA = 'MACULA Hebrew and Greek (Clear Bible / Biblica, CC BY 4.0)';

/** The files of the datasets: repository and path ({BOOK} is the book), each either one value or one per
 *  testament ({hbo, grc}); kind; the columns this module needs. */
export const FILES = {
  quotations: { repository: { hbo: 'hebrew-speaker-layer', grc: 'greek-nt-clause-layout' },
    path: { hbo: 'quotations/{BOOK}.jsonl', grc: 'data/quotations/{BOOK}.jsonl' }, kind: 'jsonl',
    columns: ['id', 'level', 'parent', 'speaker', 'speaker_ref', 'speaker_basis', 'speaker_id', 'speaker_name',
      'speaker_name_ref', 'speaker_members', 'divine', 'quote_type', 'basis', 'first', 'last', 'pieces'] },
  hearers: { repository: 'addressees', path: 'data/quotations/{BOOK}.jsonl', kind: 'jsonl',
    columns: ['corpus', 'quote', 'first', 'speaker_id', 'speaker', 'addressee', 'basis', 'addressee_words', 'number',
      'number_basis', 'relation', 'around'] },
  entities: { repository: 'entity-mentions', path: 'data/entities.jsonl', kind: 'jsonl', shared: true,
    columns: ['entity', 'type', 'lemmas'] },
  mentions: { repository: 'entity-mentions', path: 'data/mentions/{BOOK}.jsonl', kind: 'jsonl',
    columns: ['key', 'lang', 'entity', 'kind', 'route', 'agree'] },
  facts: { repository: 'passage-facts', path: 'data/{BOOK}.jsonl', kind: 'jsonl',
    columns: ['id', 'kind', 'value', 'first', 'last', 'ref', 'basis', 'precision', 'src', 'lic'] },
  factsCcBy: { repository: 'passage-facts', path: 'data-cc-by/{BOOK}.jsonl', kind: 'jsonl',
    columns: ['id', 'kind', 'value', 'first', 'last', 'ref', 'basis', 'precision', 'src', 'lic'] },
  sources: { repository: 'passage-facts', path: 'sources.tsv', kind: 'tsv', shared: true,
    columns: ['src', 'name', 'licence', 'attribution'] },
};

const pick = (v, lang) => (typeof v === 'string' ? v : v[lang]);

/** Where a file of the datasets is for a book: {repository, path}. */
function where(name, book) {
  const spec = FILES[name], lang = corpus(book)?.lang || 'hbo';
  return { repository: pick(spec.repository, lang), path: pick(spec.path, lang).replace('{BOOK}', book) };
}

/** The repository whose revision pins a dataset for a book (the key of `revisions`). */
export function repositoryOf(dataset, book) {
  const info = DATASETS[dataset];
  return info ? pick(info.repository, corpus(book)?.lang || 'hbo') : undefined;
}

const SPEECHES = {
  hbo: `Hebrew Bible Speaker Layer, bcv-commons, CC BY 4.0, ${HF}/hebrew-speaker-layer. It builds on MACULA Quotation and `
    + 'Speaker Data, © 2023 by Clear Bible, Inc, CC BY 4.0, https://github.com/Clear-Bible/speaker-quotations/, with '
    + `character data of Glyssen (SIL and Faith Comes By Hearing, MIT), and on ${MACULA}.`,
  grc: `Greek New Testament Clause Layout, bcv-commons, CC BY 4.0, ${HF}/greek-nt-clause-layout. Text and syntax: MACULA `
    + 'Greek, Clear Bible / Biblica (CC BY 4.0). Speeches: MACULA Quotation and Speaker Data, Clear Bible (CC BY 4.0).',
};

export const DATASETS = {
  speakers: {
    title: 'Speakers and quotations', repository: FILES.quotations.repository, needs: ['quotations'],
    optional: ['hearers', 'mentions'], license: 'CC-BY-4.0',
    attribution: (lang) => `${SPEECHES[lang]} The speaker's entity code is from Addressees, bcv-commons, ${HF}/addressees; `
      + `the kind of the naming words from Entity mentions, bcv-commons, ${HF}/entity-mentions.`,
  },
  addressees: {
    title: 'Addressees of the speeches', repository: 'addressees', needs: ['hearers', 'quotations'],
    optional: ['entities'], license: 'CC-BY-SA-4.0',
    attribution: (lang) => `Addressees, bcv-commons, CC BY-SA 4.0, ${HF}/addressees. Built from ${MACULA}, ACAI Biblical `
      + 'Entity Data (Mission Mutual, CC BY-SA 4.0, github.com/BibleAquifer/ACAI) and the bcv-commons speaker layers. The '
      + `last word of each speech from the ${SPEECHES[lang]} Lemmas of entities from Entity mentions, bcv-commons, `
      + `${HF}/entity-mentions.`,
  },
  facts: {
    title: 'Passage facts', repository: 'passage-facts', needs: ['facts', 'sources'], optional: [], license: 'CC-BY-SA-4.0',
    attribution: () => `Passage Facts, bcv-commons, CC BY-SA 4.0, ${HF}/passage-facts.`,
  },
  'facts-cc-by': {
    title: 'Passage facts (CC BY)', repository: 'passage-facts', needs: ['factsCcBy', 'sources'], optional: [],
    license: 'CC-BY-4.0',
    attribution: () => `Passage Facts, the facts of sources that are not share-alike (data-cc-by), bcv-commons, CC BY 4.0, `
      + `${HF}/passage-facts.`,
  },
  entities: {
    title: 'Entity mentions', repository: 'entity-mentions', needs: ['mentions', 'entities'], optional: [],
    license: 'CC-BY-SA-4.0',
    attribution: () => `Entity Mentions, bcv-commons, CC BY-SA 4.0, ${HF}/entity-mentions. Built from ACAI Biblical Entity `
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

/** 'JOS 20:2-6' for the words from `first` to `last` (bare keys, Hebrew or Greek). */
export function reference(book, first, last = first) {
  const place = (key) => [Number(key.slice(2, 5)), Number(key.slice(5, 8))];
  const [c1, v1] = place(first), [c2, v2] = place(last);
  if (c1 === c2 && v1 === v2) return `${book} ${c1}:${v1}`;
  return c1 === c2 ? `${book} ${c1}:${v1}-${v2}` : `${book} ${c1}:${v1}-${c2}:${v2}`;
}

const split = (s) => (s || '').split(/[\s,]+/).filter(Boolean);

/** Selectors and targets on the words of one book. */
function words(book, c) {
  const inBook = (keys) => keys.length > 0 && keys.every((k) => c.key.test(k) && k.startsWith(c.prefix));
  /** The words; with their lexemes (same order as keys) where the source gives one for each. */
  const these = (keys, lexemes = []) => {
    const sorted = [...new Set(keys)].sort();
    const selector = { type: 'Words', ref: reference(book, sorted[0], sorted.at(-1)), words: sorted.map((k) => c.p + k) };
    if (lexemes.length === keys.length) {
      const of = new Map(keys.map((k, i) => [k, lexemes[i]]));
      selector.lexemes = Object.fromEntries(sorted.map((k) => [c.p + k, of.get(k)]));
    }
    return selector;
  };
  const target = (keys, lexemes) => ({ text: c.text, selector: these(keys, lexemes), anchoring: { status: 'authored' } });
  /** The words from `first` to `last`; the verse, unresolved, where the keys cannot be read. */
  const span = (first, last, method, report) => {
    if (inBook([first, last]) && first <= last) {
      const selector = first === last ? { type: 'Words', ref: reference(book, first), words: [c.p + first] }
        : { type: 'Range', ref: reference(book, first, last), first: c.p + first, last: c.p + last };
      return { text: c.text, selector, anchoring: { status: 'derived', method } };
    }
    report.unresolved += 1;
    return { text: c.text, selector: { type: 'Passage', ref: reference(book, first) }, anchoring: { status: 'unresolved', detail: 'UNKNOWN_WORD' } };
  };
  return { inBook, these, target, span };
}

/** A language map from an entity's lemma list (`he:`, `arc:`, `el:` + lemma): the first of the testament's language. */
function lemmaLabel(lemmas, lang) {
  const tags = lang === 'grc' ? [['el:', 'grc']] : [['he:', 'hbo'], ['arc:', 'arc']];
  for (const [tag, code] of tags) {
    for (const lemma of lemmas || []) if (lemma.startsWith(tag)) return { [code]: nfc(lemma.slice(tag.length)) };
  }
  return null;
}

/** A link to an entity, with its lemma as label; `x-named` where Entity mentions counts proper nouns for it. */
function entityLink(rel, code, entities, lang) {
  const e = entities?.get(code);
  const label = lemmaLabel(e?.lemmas, lang);
  return { rel, entity: 'bcv-entity:' + code, ...(label ? { label } : {}), ...(e?.proper > 0 ? { 'x-named': true } : {}) };
}

/** How the hearer's words refer to the hearer, from Addressees' own `addressee_words_kind`. */
function wordsKind(kinds) {
  const k = split(kinds);
  if (k.includes('explicit')) return 'explicit';
  return k.length && k.every((x) => x === 'pronominal') ? 'pronominal' : null;
}

/** word key -> entity -> kind, from Entity mentions. */
function mentionIndex(mentions) {
  const index = new Map();
  for (const m of mentions || []) {
    if (!index.has(m.key)) index.set(m.key, new Map());
    index.get(m.key).set(m.entity, m.kind);
  }
  return index;
}

/** How these words refer to the entity, as Entity mentions says: 'explicit' where one of them is a name or noun
 *  (of this entity or another: the data may link 'the king' and the verb 'sent' to two codes of one person); else
 *  'pronominal' (a pronoun or suffix) or 'subject' (a verb whose implied subject it is); null if unknown. */
function kindOf(keys, entity, index) {
  if (keys.some((k) => [...(index.get(k)?.values() || [])].includes('explicit'))) return 'explicit';
  const kinds = keys.map((k) => index.get(k)?.get(entity)).filter(Boolean);
  return ['pronominal', 'subject'].find((k) => kinds.includes(k)) || null;
}

// ---------------------------------------------------------------- the datasets

function speakers({ book, c, home, files, repository }) {
  const method = `${HF}/${repository}`;
  const w = words(book, c);
  const report = { annotations: 0, named: 0, far: 0, properNames: 0, unresolved: 0, entities: 0, pronominal: 0, namedPersons: 0 };
  const entityOf = new Map((files.hearers || []).filter((r) => r.speaker && !r.speaker.startsWith('lemma:'))
    .map((r) => [r.quote, r.speaker]));
  const index = mentionIndex(files.mentions);
  const out = [];
  for (const r of files.quotations) {
    if (!r.first.startsWith(c.prefix)) continue;
    const ann = { id: `${home}/a/${r.id}`, motivation: 'classifying', category: ['gilyon:discourse/quotation'],
      target: w.span(r.first, r.last, method, report) };
    const links = [];
    const code = entityOf.get(r.id);
    const name = r.speaker ? { [c.lang]: nfc(r.speaker) } : null;
    const named = r.speaker_name ? { 'x-named': true } : {};
    const refs = split(r.speaker_ref);
    if (refs.length) {
      if (w.inBook(refs)) {
        const kind = code ? kindOf(refs, code, index) : null;
        links.push({ rel: 'speaker', target: w.target(refs, split(r.speaker_lexemes)), ...(name ? { label: name } : {}),
          ...(kind ? { 'x-kind': kind } : {}) });
        report.named += 1;
        if (kind && kind !== 'explicit') report.pronominal += 1;
      } else {
        report.far += 1;                                     // the naming words are in another book
      }
    }
    const nameRefs = split(r.speaker_name_ref);                // the words that give the speaker's proper name
    if (nameRefs.length && w.inBook(nameRefs) && nameRefs.join(' ') !== refs.join(' ')) {
      links.push({ rel: 'speaker', target: w.target(nameRefs, split(r.speaker_name_lexemes)),
        ...(r.speaker_name ? { label: { [c.lang]: nfc(r.speaker_name) } } : {}), 'x-properName': true });
      report.properNames += 1;
    }
    if (r.speaker_id) {
      const proper = r.speaker_name ? { [c.lang]: nfc(r.speaker_name) } : name;
      links.push({ rel: 'speaker', entity: 'bcv-speaker:' + r.speaker_id, ...(proper ? { label: proper } : {}), ...named });
    }
    if (code) {
      links.push({ rel: 'speaker', entity: 'bcv-entity:' + code, ...named });
      report.entities += 1;
    }
    if (r.speaker_name) report.namedPersons += 1;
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
  const layer = c.lang === 'hbo' ? 'the Hebrew Bible Speaker Layer' : 'the Greek New Testament Clause Layout (its table of speeches)';
  const description = `Who speaks which words in ${NAMES[book]}: every quotation of ${layer}, `
    + 'converted to Gilyon where it is read; this collection is not stored or published by anyone. Each annotation is '
    + `one quotation, on the ${c.script} words from its first to its last, by the source's own MACULA identifiers. The `
    + `speaker is in \`links\`: the words of the text that name the speaker, with the ${c.script} lemmas as label and the `
    + 'words\' lexemes (`lexemes`); where the speaker\'s proper name is given by other words of the book, a link to those '
    + 'words too, marked `x-properName`; the speaker layer\'s identifier of the person or group, the same in every '
    + 'quotation they speak; and the entity code the Addressees dataset gives the speaker (`bcv-entity:`, as in the '
    + 'Addressees and Entity mentions datasets). '
    + '`x-named` on the identifier and the entity code says that the speaker layer gives the speaker a proper name. '
    + '`x-kind` on the naming words says how they refer to the speaker\'s entity in the Entity mentions dataset: '
    + '`explicit` (a name or noun), `pronominal` (a pronoun or pronoun suffix) or `subject` (a verb whose implied '
    + 'subject the speaker is). '
    + '`source.level`, `source.parent`, `source.found`, `source.speakerBasis`, `source.quoteType` and `source.divine` '
    + 'are the source\'s own values. Anchoring is `derived`: no person has confirmed the spans (the source\'s card says '
    + 'how they were found). Changes from the original: the source\'s other columns and tables are not included; a link '
    + 'to the speaker\'s words is left out where those words are in another book (and so is one to the proper name); the '
    + 'entity code is added from the Addressees dataset and the kind of the naming words from Entity mentions.';
  return { out, report, description };
}

function addressees({ book, c, home, files }) {
  const method = `${HF}/${pick(FILES.quotations.repository, c.lang)}`;
  const w = words(book, c);
  const report = { annotations: 0, unresolved: 0, unknown: [], pronominal: 0, 'an entity': 0, 'a common noun, by its word': 0 };
  const last = new Map(files.quotations.map((r) => [r.id, r.last]));
  const entities = files.entities ? new Map(files.entities.map((e) => [e.entity, e])) : null;
  const out = [];
  for (const r of files.hearers) {
    if (r.corpus !== c.lang || !r.first.startsWith(c.prefix) || !r.addressee) continue;
    if (!last.has(r.quote)) { report.unknown.push(r.quote); continue; }   // a quotation the speaker layer read lacks
    const links = [];
    const keys = split(r.addressee_words);
    const entity = r.addressee.startsWith('lemma:') ? null : r.addressee;
    if (w.inBook(keys)) {
      const kind = wordsKind(r.addressee_words_kind);
      links.push({ rel: 'addressee', target: w.target(keys), ...(kind ? { 'x-kind': kind } : {}) });
      if (kind === 'pronominal') report.pronominal += 1;
    }
    const src = { quotation: r.quote, basis: r.basis };
    if (!entity) {
      src.addressee = r.addressee;
      report['a common noun, by its word'] += 1;
      if (!links.length) continue;
    } else {
      links.push(entityLink('addressee', entity, entities, c.lang));
      report['an entity'] += 1;
    }
    if (r.speaker && !r.speaker.startsWith('lemma:')) links.push(entityLink('speaker', r.speaker, entities, c.lang));
    for (const [k, col] of [['number', 'number'], ['numberBasis', 'number_basis'], ['relation', 'relation'], ['around', 'around']]) {
      if (r[col]) src[k] = r[col];
    }
    out.push({ first: r.first, annotation: { id: `${home}/a/${r.quote}`, motivation: 'identifying',
      category: ['gilyon:discourse/addressee'], target: w.span(r.first, last.get(r.quote), method, report),
      links, source: src } });
    report.annotations += 1;
  }
  const description = `Who each speech in ${NAMES[book]} is said to: the quotations of the bcv-commons Addressees `
    + 'dataset that have a hearer, converted to Gilyon where they are read; this collection is not stored or published by '
    + `anyone. Each annotation is on the words of one quotation of the bcv-commons ${c.script} speaker layer (the same last `
    + 'part of the identifier as in the speakers collection of this adapter). `links` name the hearer (`addressee`): the words of '
    + 'the text that name the hearer, where the clause introducing the speech has them, and the hearer\'s entity code; '
    + `and the speaker's entity code (\`speaker\`); an entity has a ${c.script} lemma as its label where the Entity mentions `
    + 'dataset gives one, and `x-named` where that dataset counts proper nouns among its mentions. `x-kind` on the '
    + 'hearer\'s words is the source\'s `addressee_words_kind`: `explicit` (a noun or name) or `pronominal` (a pronoun or '
    + 'pronoun suffix, such as "to her"). '
    + '`source.basis` says how the hearer was found: `inquit`, `second_person`, `turn`, `messenger`. '
    + '`source.number`, `source.relation` and `source.around` are the source\'s own values; `source.addressee` is the lemma '
    + 'of a hearer that is no entity (`lemma:<number>`). The source states that nothing was checked by hand. Not '
    + 'included: quotations without a hearer, the second-person check on its own, and the table of persons.';
  return { out, report, description };
}

function entityMentions({ book, c, home, files }) {
  const report = { annotations: 0, unknown: [], kinds: {} };
  const entities = new Map(files.entities.map((e) => [e.entity, e]));
  const out = [];
  for (const m of files.mentions) {
    if (m.lang !== c.lang || !m.key.startsWith(c.prefix) || !c.key.test(m.key)) continue;
    const e = entities.get(m.entity);
    if (!e || !TYPES[e.type]) { report.unknown.push(m.entity); continue; }
    out.push({ first: m.key, annotation: { id: `${home}/a/${c.p}${m.key}.${m.entity}`, motivation: 'identifying',
      category: [TYPES[e.type]],
      target: { text: c.text, selector: { type: 'Words', ref: reference(book, m.key), words: [c.p + m.key] }, anchoring: { status: 'authored' } },
      links: [entityLink('denotes', m.entity, entities, c.lang)],
      source: { kind: m.kind, route: m.route, agree: m.agree } } });
    report.kinds[m.kind] = (report.kinds[m.kind] || 0) + 1;
    report.annotations += 1;
  }
  const description = `Who or what the words of ${NAMES[book]} refer to: the bcv-commons Entity Mentions dataset, `
    + 'converted to Gilyon where it is read; this collection is not stored or published by anyone. Each annotation is one '
    + `row of the source: one ${c.script} word, by its MACULA identifier, and one entity (a person, place, group, deity, `
    + 'object, plant or animal). `source.kind` says what the word is: `explicit` (a name or noun), `pronominal` (a '
    + 'pronoun or pronoun suffix), `subject` (a verb whose implied subject the entity is), `other`. `source.route` says '
    + 'where the link comes from: `acai`, `chain` (MACULA\'s reference from the word) or `acai+chain`. `source.agree` is '
    + '`differs` where the two routes name different entities: the word then has one annotation for each, and neither is '
    + `preferred. The entity is in \`links\` by its neutral code (\`bcv-entity:\`), with a ${c.script} lemma as the label `
    + 'where the source has one. The rows of route `acai` are ACAI\'s own word links: a reader that also shows an ACAI '
    + 'collection shows them twice. Not included: the table of kinship.';
  return { out, report, description };
}

/** passage-facts sources whose words were found from a translation: their facts are `derived`. */
const FROM_A_TRANSLATION = new Set(['clear', 'layer', 'tn', 'ult', 'bsb']);
/** Members of a fact this module turns into something else (target, links, categories, identifiers). */
const HANDLED = new Set(['id', 'kind', 'value', 'first', 'last', 'ref', 'basis', 'precision', 'src', 'lic', 'of', 'verb',
  'tn_id', 'after', 'lines', 'to_first', 'to_last', 'from_facts']);
const camel = (k) => k.replace(/_([a-z])/g, (_, x) => x.toUpperCase());

/** The book of a word key, with its words' tools (a cross reference may point into another book). */
function bookOf(key) {
  const n = Number(key.slice(0, 2));
  return n <= OT.length && key.length === 12 ? OT[n - 1] : n >= 40 && key.length === 11 ? NT[n - 40] : null;
}

function passageFacts({ book, c, home, files }) {
  const method = `${HF}/passage-facts`;
  const w = words(book, c);
  const rows = files.facts || files.factsCcBy;
  const report = { annotations: 0, unresolved: 0, kinds: {}, notes: 0 };
  const word = (v) => (typeof v === 'string' && c.key.test(v) ? c.p + v : Array.isArray(v) ? v.map(word) : v);
  const byId = new Map(rows.map((r) => [r.id, r]));
  // The source's identifiers of Hebrew facts are running numbers that move between builds: make stable ones from
  // the kind, the code, the first word and the sources (facts alike in all four are numbered in file order).
  const ids = new Map(), seen = new Map();
  for (const r of rows) {
    if (r.kind === 'quote') continue;
    const base = `${r.kind === 'frame' ? 'frame' : `${r.kind}.${r.value}`}.${c.p}${r.first}.${r.src.join('+')}`;
    seen.set(base, (seen.get(base) || 0) + 1);
    ids.set(r.id, `${home}/a/${base}${seen.get(base) > 1 ? '.' + seen.get(base) : ''}`);
  }
  const speech = (q) => (q.startsWith('n') ? `${HOME}/greek-nt-clause-layout/a/${q.slice(1)}` : `${HOME}/hebrew-speaker-layer/a/${q}`);
  const about = (id) => { const r = byId.get(id); return !r ? null : r.kind === 'quote' ? speech(r.quote) : ids.get(id) || null; };
  const out = [], used = new Set();
  for (const r of rows) {
    if (r.kind === 'quote') continue;                    // the speeches are in the speakers collection
    const derived = r.src.some((s) => FROM_A_TRANSLATION.has(s));
    const anchoring = derived ? { status: 'derived', method } : { status: 'authored' };
    const category = [r.kind === 'frame' ? 'pf:frame' : `pf:${r.kind}/${r.value}`];
    let target;
    if (r.precision === 'p.verse') {
      target = { text: c.text, selector: { type: 'Passage', ref: r.ref } };
    } else if (r.kind === 'section') {                   // a break stands after a word
      target = w.inBook([r.after])
        ? { text: c.text, selector: { type: 'Point', ref: reference(book, r.after), after: c.p + r.after }, anchoring }
        : null;
    } else if (w.inBook([r.first, r.last]) && r.first <= r.last) {
      const selector = r.first === r.last ? { type: 'Words', ref: reference(book, r.first), words: [c.p + r.first] }
        : { type: 'Range', ref: reference(book, r.first, r.last), first: c.p + r.first, last: c.p + r.last };
      target = { text: c.text, selector, anchoring };
    }
    if (!target) {
      report.unresolved += 1;
      target = { text: c.text, selector: { type: 'Passage', ref: r.ref }, anchoring: { status: 'unresolved', detail: 'UNKNOWN_WORD' } };
    }
    const ann = { id: ids.get(r.id), motivation: 'classifying', category, target };
    const links = [];
    for (const id of [r.of, r.verb]) {
      const url = id && about(id);
      if (url) links.push({ rel: 'about', url });
    }
    if (r.to_first && r.to_last && bookOf(r.to_first) && bookOf(r.to_first) === bookOf(r.to_last)) {
      const other = bookOf(r.to_first), oc = corpus(other);
      links.push({ rel: 'related', target: { text: oc.text, selector: { type: 'Range', ref: reference(other, r.to_first, r.to_last),
        first: oc.p + r.to_first, last: oc.p + r.to_last }, anchoring: { status: 'authored' } } });
    }
    const src = { basis: r.basis, sources: r.src, licence: r.lic };
    if (r.kind === 'frame') src.lemma = nfc(r.value);
    if (r.kind === 'note') {
      category.push('uw:' + r.value.split('.').slice(1).join('.'));
      src.noteId = r.tn_id;
      report.notes += 1;
    }
    if (r.lines) src.lines = r.lines.length;
    if (r.from_facts) src.fromFacts = r.from_facts.map((id) => about(id) || id);
    for (const [k, v] of Object.entries(r)) if (!HANDLED.has(k)) src[camel(k)] = word(v);
    if (r.value === 'fm.tx.refrain' && Array.isArray(r.occurrences) && r.occurrences.length
      && r.occurrences.every(([a, b]) => w.inBook([a, b]) && a <= b) && target.selector.type !== 'Passage') {
      category.unshift('gilyon:structure/refrain');
      const units = r.occurrences.map(([a, b], i) => ({ id: String(i + 1), label: String(i + 1),
        selector: a === b ? { type: 'Words', ref: reference(book, a), words: [c.p + a] }
          : { type: 'Range', ref: reference(book, a, b), first: c.p + a, last: c.p + b } }));
      ann.structure = { units, relations: [{ type: 'repeats', units: units.map((u) => u.id) }] };
      delete src.occurrences;
    }
    if (links.length) ann.links = links;
    if (r.lic === 'CC BY 4.0' && files.facts) ann.license = 'CC-BY-4.0';
    ann.source = src;
    for (const s of r.src) used.add(s);
    out.push({ first: r.kind === 'section' ? r.after : r.first, annotation: ann });
    report.kinds[r.kind] = (report.kinds[r.kind] || 0) + 1;
    report.annotations += 1;
  }
  const credits = (files.sources || []).filter((s) => used.has(s.src) && s.attribution).map((s) => s.attribution);
  const subset = files.facts ? '' : ' (only the facts of sources that are not share-alike: `data-cc-by/`)';
  const description = `Facts about the passages of ${NAMES[book]}: the bcv-commons Passage Facts dataset${subset}, converted `
    + 'to Gilyon where it is read; this collection is not stored or published by anyone. Each annotation is one fact of '
    + `the source, on the ${c.script} words the source ties it to, and its content is its category: \`pf:<kind>/<code>\`, `
    + 'the source\'s own kind and code, explained in the source\'s table `codes.tsv`. Kinds: `voice` (the narrator\'s '
    + 'words), `frame` (the verb that introduces a speech; its lemma in `source.lemma`), `domain` (that verb\'s meaning '
    + 'domain), `delivery`, `force` (a command, prohibition, wish or question, by the grammar; `source.at` names the words '
    + 'read), `addressee`, `section` (a paragraph mark, as a position after a word), `form` (a song or list layout, '
    + 'printed or translated poetry lines, a line that comes back), `mood`, `link` (a passage a commentary cites, linked '
    + 'as `related`), `cue`, `note` (a place where an unfoldingWord Translation Note speaks of speech, address or poetry; '
    + 'the article is also a `uw:` category, the note\'s identifier is `source.noteId`). A fact about a speech links to '
    + 'that speech in the speakers collection of this adapter (`about`), and a fact about an introducing verb to the '
    + '`frame` annotation. A line that comes back in its chapter is a structure of category `gilyon:structure/refrain`. '
    + '`source.basis`, `source.sources`, `source.licence` and the other members of `source` are the source\'s own (word '
    + `keys with the ${c.p === 'o' ? '`o`' : '`n`'} prefix)${files.facts ? '; an annotation whose fact is CC BY 4.0 says so in `license`' : ''}. `
    + 'Anchoring is `authored` where the fact is stated on the original text itself, `derived` where its words were found '
    + 'from a translation. Changes from the original: the `quote` facts are left out (the speakers collection holds '
    + 'them); identifiers are made from the kind, the code, the first word and the sources, because the source\'s are '
    + 'running numbers; the printed lines of a layout are counted, not listed.';
  return { out, report, description, credits };
}

const BUILD = { speakers, addressees, entities: entityMentions, facts: passageFacts, 'facts-cc-by': passageFacts };

function lastChapter(ref) {
  const [start, end = ''] = ref.split(' ')[1].split('-');
  return Number((end.includes(':') ? end : start).split(':')[0]);
}

/** Convert one book of a dataset.
 *  dataset    'speakers', 'addressees' or 'entities'.
 *  book       'JOS', 'JHN': a book of the Hebrew Bible or the New Testament.
 *  files      {quotations, hearers, entities, mentions}: the text of each file the dataset reads, as published
 *             (see DATASETS[dataset].needs and .optional; FILES gives where each is); `text` is short for
 *             `files.quotations`, the speeches of the book.
 *  revisions  {repository: revision} the files were read at, for the record (default 'main').
 *  -> collection {id, manifestUrl, manifest, files: Map(path -> object), bytes: Map(path -> Uint8Array), report} */
export async function convert({ dataset, book, files = {}, text = null, revisions = {} }) {
  const info = DATASETS[dataset];
  if (!info) throw new Error(`unknown dataset ${dataset}: one of ${Object.keys(DATASETS).join(', ')}`);
  const c = corpus(book);
  if (!c) throw new Error(`no such book: ${book}`);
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
    const bad = rows.quotations.filter((r) => !r.id || !c.key.test(r.first)).map((r) => `row ${r.id || '?'}: first ${r.first}`);
    if (bad.length) throw new BcvFormatError(`the speeches of ${book} have rows this adapter cannot read`, bad);
  }

  const repository = pick(info.repository, c.lang);
  const home = `${HOME}/${repository}`, low = book.toLowerCase();
  const root = dataset === 'facts-cc-by' ? `${home}/cc-by/${book}` : `${home}/${book}`;
  const { out, report, description: what, credits = [] } = BUILD[dataset]({ book, c, home, files: rows, repository });
  const read = [...new Set([...info.needs, ...info.optional].filter((n) => rows[n]).map((n) => where(n, book).repository))];
  const sources = read.map((repo) => `${HF}/${repo}/tree/${revisions[repo] || 'main'}`);
  const description = `${what} Read from ${sources.join(', ')}.`;
  const credit = { license: info.license,
    attribution: `${info.attribution(c.lang)}${credits.length ? ` Sources of the facts used here: ${credits.join('; ')}.` : ''} Converted to Gilyon where it is read, by the bcv-commons adapter ${VERSION}; `
      + 'changes are listed in the description.' };
  const used = new Set([c.text]);                         // the texts the targets and links are on (the same in every file)
  for (const { annotation: a } of out) for (const t of [a.target, ...(a.links || []).map((l) => l.target)]) if (t?.text) used.add(t.text);
  const declared = Object.fromEntries([...used].sort().map((t) => [t, TEXTS[t]]));

  const chapters = new Map();
  for (const x of out) {
    const ch = Number(x.first.slice(2, 5));
    if (!chapters.has(ch)) chapters.set(ch, []);
    chapters.get(ch).push(x);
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
    const doc = { gilyon: '0.1', conformsTo: list.some((a) => a.structure) ? 2 : 1, id: docId, bodies: 'separate',
      meta: { title: `${info.title} in ${book} ${chapter}`, description, ...credit, status: 'draft',
        source: { title: `bcv-commons/${repository}`, url: sources[0] },
        generator: { name: 'adapters/js/bcv.mjs (bcv-commons/gilyon)', type: 'Software', version: VERSION } },
      texts: declared, annotations: list };
    entries.push({ path: `${stem}.gilyon.json`, id: docId, books: [book], ref, annotations: list.length,
      sha256: await put(`${stem}.gilyon.json`, doc) });
  }
  const manifest = { gilyon: '0.1', id: root, title: { en: `${info.title} in ${NAMES[book]}` }, description, ...credit,
    texts: declared, files: entries };
  await put('manifest.json', manifest);
  return { id: root, manifestUrl: `${root}/manifest.json`, manifest, files: result, bytes, report };
}

// ---------------------------------------------------------------- fetching

/** The address of a dataset file on Hugging Face. */
export function fileUrl(name, book, revision = 'main') {
  const { repository, path } = where(name, book);
  return `${HF}/${repository}/resolve/${revision}/${path}`;
}

const KEEP = 12;                                             // files of single books kept, per fetcher
const cache = new Map();                                     // fetcher -> url -> {text: Promise, shared}

/** Let go of the files kept in memory. */
export function clearCache() { cache.clear(); }

async function fetchText(url, fetcher, shared) {
  if (!cache.has(fetcher)) cache.set(fetcher, new Map());
  const kept = cache.get(fetcher);
  if (kept.has(url)) {
    const hit = kept.get(url);
    kept.delete(url); kept.set(url, hit);                    // the most recently used last
    return hit.text;
  }
  const text = (async () => {
    const res = await fetcher(url);
    if (!res.ok) throw Object.assign(new Error(`${url}: HTTP ${res.status}`), { status: res.status });
    return res.text();
  })().catch((e) => { kept.delete(url); throw e; });
  kept.set(url, { text, shared });
  const single = [...kept].filter(([, v]) => !v.shared);
  for (const [u] of single.slice(0, Math.max(0, single.length - KEEP))) kept.delete(u);
  return text;
}

/** Fetch one book of a dataset from Hugging Face and convert it.
 *  revisions  {repository: revision}: 'main' (the default) for the latest, or a commit to pin what is read
 *             (repositoryOf(dataset, book) names the dataset's own repository).
 *  An optional file that cannot be fetched is left out and named in `report.missing`. A book's file that
 *  does not exist (HTTP 404: the datasets publish none for a book without rows, such as Philemon's speeches)
 *  is read as empty and named in `report.empty`. */
export async function load({ dataset, book, revisions = {}, fetcher = fetch }) {
  const info = DATASETS[dataset];
  if (!info) throw new Error(`unknown dataset ${dataset}: one of ${Object.keys(DATASETS).join(', ')}`);
  if (!corpus(book)) throw new Error(`no such book: ${book}`);
  const files = {}, missing = [], empty = [];
  await Promise.all([...info.needs, ...info.optional].map(async (name) => {
    const url = fileUrl(name, book, revisions[where(name, book).repository] || 'main');
    try {
      files[name] = await fetchText(url, fetcher, FILES[name].shared);
    } catch (e) {
      if (e.status === 404 && !FILES[name].shared) { files[name] = ''; empty.push(url); return; }
      if (info.needs.includes(name)) throw e;
      missing.push(url);
    }
  }));
  const collection = await convert({ dataset, book, files, revisions });
  Object.assign(collection.report, { missing, empty });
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
