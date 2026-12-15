// Vendored from bcv-commons/gilyon adapters/js/unfoldingword.mjs at e21642b0cfa61fba7d2f2e6b600b5560ca15e077
// (2026-12-15), unchanged. To update: copy the file again and change the commit here.

// unfoldingWord Translation Notes -> Gilyon, converted where they are read (Node 20+ or a browser, no dependencies).
//
// unfoldingWord publishes its notes as one TSV file per Bible book (git.door43.org/unfoldingWord/en_tn). A
// note quotes the Hebrew or Greek words it is about, with the number of the occurrence in the verse. This
// module reads the notes where they are published, finds the quoted words in the base text, and gives back a
// Gilyon collection for one book, in memory: a manifest, one annotation document and one body document per
// chapter (spec sections 8, 9 and 16). Nothing is stored or republished.
//
//   load({ book, chapters, revision })                 fetch and convert
//   convert({ book, chapters, notes, words, verses })  convert what was fetched (no network)
//   reader(collection)                                 a read function for a Gilyon reader
//
// What load() reads, a chapter at a time except the notes:
//   the notes        git.door43.org/unfoldingWord/en_tn, tn_<BOOK>.tsv
//   Hebrew words     MACULA Hebrew at the pinned release, WLC/lowfat, one XML file per chapter (about 50 kB compressed)
//   Greek words      bcv-commons/greek-nt-clauses on Hugging Face (MACULA Greek, Nestle 1904), one JSON file per chapter
//   verse numbering  bcv-commons/compact-alignments, _index/_versification_eng.json: the notes count verses as
//                    English Bibles do, the base text as Hebrew Bibles do
//
// Words are found by method `quote-occurrence/1` (registries/methods.json) and nobody has reviewed the result:
// anchors are `derived`, with a tier. A note whose quotation is not found stays at its verse, `unresolved`. The
// notes quote unfoldingWord's own Hebrew and Greek texts, which differ from the base texts in places.
//
// The module refuses input that is not in the shape it knows (UnfoldingwordFormatError).

export const VERSION = '0.1';
export const HOME = 'https://gilyon.org/adapted/unfoldingword';   // identifiers only; nothing is served there
export const DOOR43 = 'https://git.door43.org/unfoldingWord';
export const METHOD = 'quote-occurrence/1';

/** The base texts (registries/base-texts.json). */
export const TEXTS = {
  heb: { role: 'base', edition: 'WLCM', release: '26.04.13', revision: '47db250bd55d0d8577f2a94fba114ef16c35b23c' },
  grc: { role: 'base', edition: 'N1904', release: '24.06.17' },
  ref: { role: 'reference', versification: 'eng' },
};
export const HEBREW = `https://raw.githubusercontent.com/Clear-Bible/macula-hebrew/${TEXTS.heb.release}/WLC/lowfat`;
export const GREEK = 'https://huggingface.co/datasets/bcv-commons/greek-nt-clauses/resolve/main/data';
export const NUMBERING = 'https://huggingface.co/datasets/bcv-commons/compact-alignments/resolve/main/_index/_versification_eng.json';
/** Sources that are read at one fixed revision, whatever their latest is. */
export const PINNED = { 'https://github.com/Clear-Bible/macula-hebrew': TEXTS.heb.release };

export const DATASETS = {
  en_tn: {
    title: 'unfoldingWord Translation Notes', language: 'en', folder: 'eng', license: 'CC-BY-SA-4.0',
    attribution: 'The original work by unfoldingWord is available from unfoldingword.org/utn (CC BY-SA 4.0).',
  },
};

const OT = ('GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM '
  + 'EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL').split(' ');
const NT = ('MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN '
  + 'JUD REV').split(' ');
/** Chapters of the base texts: what there is to fetch. */
const CHAPTERS = ('50 40 27 36 34 24 21 4 31 24 22 25 29 36 10 13 10 42 150 31 12 8 66 52 5 48 12 14 4 9 1 4 7 3 3 3 2 14 3 '
  + '28 16 24 21 28 16 16 13 6 6 4 4 5 3 6 4 3 1 13 5 5 3 5 1 1 1 22').split(' ').map(Number);
const COLUMNS = ['Reference', 'ID', 'Tags', 'SupportReference', 'Quote', 'Occurrence', 'Note'];
const SUPPORT = 'rc://*/ta/man/translate/';

export class UnfoldingwordFormatError extends Error {
  constructor(message, problems = []) {
    super(`${message}${problems.length ? ': ' + problems.slice(0, 5).join('; ') : ''}`);
    this.name = 'UnfoldingwordFormatError';
    this.problems = problems;
  }
}

// ---------------------------------------------------------------- small tools

const nfc = (s) => s.normalize('NFC');
const pad = (n) => String(n).padStart(3, '0');

export async function sha256(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const serialise = (obj) => new TextEncoder().encode(JSON.stringify(obj, null, 1) + '\n');

function corpus(book) {
  if (OT.includes(book)) return { text: 'heb', p: 'o', key: /^\d{12}$/ };
  if (NT.includes(book)) return { text: 'grc', p: 'n', key: /^\d{11}$/ };
  return null;
}
const chaptersOf = (book) => CHAPTERS[[...OT, ...NT].indexOf(book)];

// ---------------------------------------------------------------- the files

/** The rows of a notes file. A row without the seven columns is named in `malformed` and left out. */
export function notesOf(tsv, name = 'the notes') {
  const lines = tsv.replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
  const head = (lines.shift() || '').split('\t');
  if (head.join() !== COLUMNS.join()) throw new UnfoldingwordFormatError(`${name}: not in the form this adapter knows`, [`columns ${head.join(', ')}`.slice(0, 200)]);
  const rows = [], malformed = [];
  for (const line of lines) {
    const x = line.split('\t'), [ref, id, , support, quote, occurrence, note] = x;
    const m = /^(front|\d+):(intro|front|\d+(?:[-–,]\d+)*)$/.exec(ref);
    if (x.length !== 7 || !m || !/^[a-z0-9]{4}$/.test(id) || !/^-?\d*$/.test(occurrence)) { malformed.push(`${ref} ${id ?? ''}`.trim().slice(0, 40)); continue; }
    rows.push({ ref, id, support, quote, occurrence: Number(occurrence), note, chapter: m[1] === 'front' ? 0 : Number(m[1]), verse: m[2] });
  }
  if (rows.length < malformed.length) throw new UnfoldingwordFormatError(`${name}: not in the form this adapter knows`, malformed);
  return { rows, malformed };
}

/** The word parts of a chapter of MACULA Hebrew's lowfat XML, in order: [{id, text, lexeme}]. Parts without an
 *  identifier of their own (the article hidden in a preposition) are left out. */
export function hebrewWords(xml) {
  const out = new Map();
  for (const [, attrs, text] of xml.matchAll(/<w\s([^>]*)>([^<]*)<\/w>/g)) {
    const id = /xml:id="(o\d{12})"/.exec(attrs)?.[1];
    if (!id || !/[א-ת]/.test(text)) continue;
    const lexeme = /strongnumberx="(\d+[a-z]?)"/.exec(attrs)?.[1];   // a word with two numbers ("1886a|0725") gets none
    out.set(id, { id, text: nfc(text.trim()), ...(lexeme ? { lexeme: 'hbo:' + lexeme } : {}) });
  }
  if (!out.size) throw new UnfoldingwordFormatError('a chapter of MACULA Hebrew without words');
  return [...out.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** The words of a chapter of greek-nt-clauses, in order: [{id, text}]. */
export function greekWords(json) {
  const out = new Map();
  for (const segments of Object.values(json?.verses || {})) {
    for (const s of segments) for (const w of s.words || []) if (/^\d{11}$/.test(w.id)) out.set('n' + w.id, { id: 'n' + w.id, text: nfc(w.surface) });
  }
  if (!out.size) throw new UnfoldingwordFormatError('a chapter of greek-nt-clauses without words');
  return [...out.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** English verse -> the verses of the base text, for one book. `map`: base-text verse -> English verse, where they differ. */
export function numbering(map, book) {
  const back = new Map(), moved = new Set();
  for (const [base, eng] of Object.entries(map)) {
    if (!base.startsWith(book + ' ') || !eng.startsWith(book + ' ')) continue;
    const key = eng.split(' ')[1];
    moved.add(base.split(' ')[1]);
    if (!back.has(key)) back.set(key, []);
    back.get(key).push(base.split(' ')[1].split(':').map(Number));
  }
  /** -> [[chapter, verse], ...]; `verse` is a number or 'title'. The verse of the same number is among them where the map
   *  does not say it is another one; the base text may not have it (Malachi 4:1 is only 3:19 there). */
  return (chapter, verse) => {
    const key = `${chapter}:${verse}`;
    if (back.has(key)) {                                     // several verses of the base text can be one English verse
      const own = verse === 'title' || moved.has(key) ? [] : [[chapter, verse]];
      return [...own, ...back.get(key)].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    }
    if (verse === 'title') return [[chapter, 1]];            // a title that is the beginning of the first verse
    return moved.has(key) ? [] : [[chapter, verse]];
  };
}

// ---------------------------------------------------------------- finding the quoted words

const letters = (s) => s.replace(/[^א-ת]/g, '');
/** Hebrew letters with vowel points, without cantillation. */
const pointed = (s) => s.normalize('NFD').replace(/[^א-תְ-ׇּׁׂ]/g, '');
/** A Hebrew word written without vowels. */
const bare = (s) => pointed(s) === letters(s);
/** Greek without case, punctuation and the accents of pitch, which change with the word's neighbours. */
const breathed = (s) => s.normalize('NFD').toLowerCase().replace(/[̀́͂]/g, '').replace(/[^\p{L}\p{M}]/gu, '').replace(/ς/g, 'σ');
const plain = (s) => breathed(s).replace(/\p{M}/gu, '');

/** Short forms of Greek words before a vowel. */
const FULL = { αλλ: 'αλλα', δι: 'δια', επ: 'επι', εφ: 'επι', απ: 'απο', αφ: 'απο', κατ: 'κατα', καθ: 'κατα', μετ: 'μετα', μεθ: 'μετα',
  παρ: 'παρα', υπ: 'υπο', υφ: 'υπο', αντ: 'αντι', ανθ: 'αντι', δ: 'δε', ουδ: 'ουδε', μηδ: 'μηδε', ουκ: 'ου', ουχ: 'ου', εξ: 'εκ' };
/** Greek letters without the differences of spelling between editions: short forms, doubled letters (Ἰωάννης, Ἰωάνης),
 *  ει for ι (Λευείτης), the movable ν, and the ν of a compound before another consonant. */
const spelled = (s) => {
  const w = plain(s);
  return (FULL[w] || w).replace(/ει/g, 'ι').replace(/(.)\1/g, '$1').replace(/([ιε])ν$/, '$1').replace(/^(σ?[υε])ν(?=[κγχπβφμλ])/, (_, a) => a + 'ν')
    .replace(/^(σ?[υε])[γμλ](?=[κγχπβφμλ])/, '$1ν');
};

/** How exactly a quoted word and a word of the text must agree, strictest first: [test(quoted, word, the quoted
 *  piece), tier, detail]. */
const RULES = {
  heb: [
    [(q, w) => pointed(q) === pointed(w), 'high', null],
    // a quoted word written without vowels: the written form, where the base text has the form that is read. Its
    // letters may differ, so it is known by its place, and only among at least as many words that do agree.
    [(q, w, piece) => pointed(q) === pointed(w) || (bare(q) && (letters(q) === letters(w) || piece.filter(bare).length * 2 <= piece.length)),
      'medium', 'KETIV'],
  ],
  grc: [
    [(q, w) => breathed(q) === breathed(w), 'high', null],
    [(q, w) => plain(q) === plain(w), 'medium', 'DIACRITICS'],
    [(q, w) => spelled(q) === spelled(w), 'medium', 'SPELLING'],
  ],
};

/** The words of a quotation: pieces (joined by '&' in the source) of words or word parts. */
function piecesOf(quote, text) {
  const isWord = text === 'heb' ? letters : plain;
  return quote.split(/&|…/).map((p) => p.split(text === 'heb' ? /[\s⁠־]+/ : /[\s⁠—]+/).filter((x) => isWord(x)));
}

/** -> {pieces: [[[word, quoted], ...], ...], tier, detail}, or null. `occurrence` counts in the verse from 1. */
export function resolve(words, quote, occurrence, text) {
  const pieces = piecesOf(quote, text);
  if (!pieces.length || pieces.some((p) => !p.length)) return null;
  for (const [same, tier, detail] of RULES[text]) {
    const found = [];
    let start = 0;
    for (const [k, parts] of pieces.entries()) {
      let nth = k === 0 ? Math.max(1, occurrence) : 1, at = -1;
      for (let i = start; i + parts.length <= words.length; i++) {
        if (parts.every((p, j) => same(p, words[i + j].text, parts)) && --nth === 0) { at = i; break; }
      }
      if (at < 0) break;
      found.push(parts.map((p, j) => [words[at + j], p]));
      start = at + parts.length;
    }
    if (found.length === pieces.length) return { pieces: found, tier, detail };
  }
  return null;
}

/** A Greek word that may have lost its last vowel: the chapter files leave out the mark of elision, so its form is not exact. */
const ELIDED = /^(δι|παρ)$|[βγδθκλμπτφχ]$/iu;

const place = (id) => [Number(id.slice(3, 6)), Number(id.slice(6, 9))];

function reference(book, [c1, v1], [c2, v2]) {
  if (c1 === c2) return v1 === v2 ? `${book} ${c1}:${v1}` : `${book} ${c1}:${v1}-${v2}`;
  return `${book} ${c1}:${v1}-${c2}:${v2}`;
}

function selector(book, pieces) {
  const hints = (pairs) => {
    const check = Object.fromEntries(pairs.filter(([w]) => !ELIDED.test(w.text)).map(([w]) => [w.id, w.text]));
    const lexemes = Object.fromEntries(pairs.filter(([w]) => w.lexeme).map(([w]) => [w.id, w.lexeme]));
    return { ...(Object.keys(check).length ? { check } : {}), ...(Object.keys(lexemes).length ? { lexemes } : {}) };
  };
  const one = (pairs) => {
    const ref = reference(book, place(pairs[0][0].id), place(pairs.at(-1)[0].id));
    return pairs.length > 3                                  // spec 7.4: a Range for more than three words
      ? { type: 'Range', ref, first: pairs[0][0].id, last: pairs.at(-1)[0].id, ...hints([pairs[0], pairs.at(-1)]) }
      : { type: 'Words', ref, words: pairs.map(([w]) => w.id), ...hints(pairs) };
  };
  if (pieces.length === 1) return one(pieces[0]);
  if (pieces.every((p) => p.length <= 3)) {                  // short pieces: one list of words
    const pairs = pieces.flat();
    return { type: 'Words', ref: reference(book, place(pairs[0][0].id), place(pairs.at(-1)[0].id)), words: pairs.map(([w]) => w.id), ...hints(pairs) };
  }
  return { type: 'Composite', items: pieces.map(one) };
}

// ---------------------------------------------------------------- the wording

const LINK = /\[([^\]]*)\]\((?:\.\.\/\.\.\/([0-9a-z]{3})|\.\.)\/(\d+|front)\/(\d+|intro)\.md\)/g;
const BOOKS = new Set([...OT, ...NT]);

/** A note's Markdown with its links to other notes as Scripture links. -> {value, references} */
export function wording(note, book) {
  const references = [];
  const value = note.replace(/\\n/g, '\n').replace(LINK, (all, label, other, chapter, verse) => {
    const b = (other || book).toUpperCase();
    if (!BOOKS.has(b)) return all;
    let ref = b;
    if (chapter !== 'front') {
      ref = verse === 'intro' ? `${b} ${Number(chapter)}` : `${b} ${Number(chapter)}:${Number(verse)}`;
      const r = /(\d+):(\d+)[–-](?:(\d+):)?(\d+)$/.exec(label);   // the label may name a range, the address only its start
      if (r && verse !== 'intro' && Number(r[1]) === Number(chapter) && Number(r[2]) === Number(verse)) {
        ref += r[3] && r[3] !== r[1] ? `-${Number(r[3])}:${Number(r[4])}` : `-${Number(r[4])}`;
      }
    }
    if (!references.includes(ref)) references.push(ref);
    return `[${label}](bible:${ref.replace(' ', '.')})`;
  });
  return { value: nfc(value), references };
}

// ---------------------------------------------------------------- conversion

/** The verses a note is on, in the English numbering: [first, last] or 'title'. */
function versesOf(row) {
  if (row.verse === 'front') return 'title';
  const n = row.verse.split(/[-–,]/).map(Number);
  return [Math.min(...n), Math.max(...n)];
}

/** The chapters of the base text whose words the notes of the given chapters need. */
export function baseChapters(rows, toBase) {
  const out = new Set();
  for (const row of rows) {
    if (!row.quote || row.verse === 'intro' || row.chapter === 0) continue;
    const v = versesOf(row);
    for (const n of v === 'title' ? ['title'] : Array.from({ length: v[1] - v[0] + 1 }, (_, i) => v[0] + i)) {
      for (const [c] of toBase(row.chapter, n)) out.add(c);
    }
  }
  return [...out].sort((a, b) => a - b);
}

/** Convert the notes of one book.
 *  notes      the text of tn_<BOOK>.tsv.
 *  words      Map: chapter of the base text -> its words [{id, text, lexeme}] (hebrewWords, greekWords).
 *  verses     base-text verse -> English verse, where they differ ({'MAL 3:19': 'MAL 4:1', ...}).
 *  chapters   the notes of these chapters (English numbering) only; the book's introduction goes with chapter 1.
 *  revision   the revision the notes were read at, for the record.
 *  -> collection {id, manifestUrl, manifest, files: Map(path -> object), bytes: Map(path -> Uint8Array), report} */
export async function convert({ dataset = 'en_tn', book, chapters = null, notes, words, verses = {}, revision }) {
  const info = DATASETS[dataset], c = corpus(book);
  if (!info) throw new Error(`unknown dataset ${dataset}: one of ${Object.keys(DATASETS).join(', ')}`);
  if (!c) throw new Error(`no such book: ${book}`);
  const { rows, malformed } = notesOf(notes, `tn_${book}.tsv`);
  const toBase = numbering(verses, book);
  const report = { notes: 0, high: 0, medium: 0, unresolved: [], passages: 0, malformed };
  const home = `${HOME}/${dataset}`, root = `${home}/${book}`, low = book.toLowerCase();

  const verseWords = new Map();                              // '3:19' -> the words of that verse of the base text
  for (const list of words.values()) {
    for (const w of list) {
      const key = place(w.id).join(':');
      if (!verseWords.has(key)) verseWords.set(key, []);
      verseWords.get(key).push(w);
    }
  }
  const byChapter = new Map(), seen = new Set();
  for (const row of rows) {
    if (chapters && !chapters.includes(row.chapter) && !(row.chapter === 0 && chapters.includes(1))) continue;
    if (seen.has(row.id)) { malformed.push(`${row.ref} ${row.id} (identifier used twice)`); continue; }
    seen.add(row.id);
    const intro = row.verse === 'intro', span = intro ? null : versesOf(row);
    const category = [intro ? 'gilyon:note/introduction' : 'gilyon:note/translation'];
    if (row.support.startsWith(SUPPORT)) category.push('uw:' + row.support.slice(SUPPORT.length));
    const ref = intro ? (row.chapter === 0 ? book : `${book} ${row.chapter}`)
      : span === 'title' ? `${book} ${row.chapter}:title` : reference(book, [row.chapter, span[0]], [row.chapter, span[1]]);
    let target = { text: 'ref', selector: { type: 'Passage', ref } };
    if (!intro && row.quote) {
      const places = (span === 'title' ? ['title'] : Array.from({ length: span[1] - span[0] + 1 }, (_, i) => span[0] + i))
        .flatMap((v) => toBase(row.chapter, v)).filter((p) => verseWords.has(p.join(':')));
      const found = resolve(places.flatMap((p) => verseWords.get(p.join(':'))), row.quote, row.occurrence, c.text);
      if (found) {
        const sel = selector(book, found.pieces);
        target = { text: c.text, selector: sel,
          anchoring: { status: 'derived', method: METHOD, tier: found.tier, ...(found.detail ? { detail: found.detail } : {}) },
          fallback: { type: 'Passage', ref: reference(book, places[0], places.at(-1)) } };
        report[found.tier] += 1;
      } else {
        target.anchoring = { status: 'unresolved' };
        report.unresolved.push(`${row.ref} ${row.id}`);
      }
    } else {
      report.passages += 1;
    }
    const { value, references } = wording(row.note, book);
    const annotation = { id: `${home}/a/${book}.${row.id}`, motivation: 'commenting', category, target };
    if (references.length) annotation.links = references.map((r) => ({ rel: 'crossReference', target: { text: 'ref', selector: { type: 'Passage', ref: r } } }));
    annotation.source = { noteId: row.id, reference: row.ref };
    if (!byChapter.has(row.chapter)) byChapter.set(row.chapter, []);
    byChapter.get(row.chapter).push({ annotation, value });
    report.notes += 1;
  }

  const sourceUrl = `${DOOR43}/${dataset}/src/${revisionPath(revision)}/tn_${book}.tsv`;
  const credit = { license: info.license,
    attribution: `${info.attribution} Converted to Gilyon where it is read, by the bcv-commons unfoldingWord adapter ${VERSION}; changes are listed in the description.` };
  const description = `The notes on ${book} of the unfoldingWord Translation Notes (English), read from ${sourceUrl} and converted to Gilyon `
    + 'where they are read; this collection is not stored or published by anyone. Changes from the original: each note\'s quotation and '
    + `occurrence number are replaced by the identifiers of the quoted words in ${c.text === 'heb' ? 'MACULA Hebrew' : 'MACULA Greek (Nestle 1904)'}, found by software `
    + `and not reviewed (method ${METHOD}); a note whose quotation was not found is at its verse; links between notes are rewritten as Scripture links `
    + '(bible:) and repeated as structured links; the wording of the notes is otherwise unchanged, in Markdown. `source.noteId` is the ID column '
    + 'of the original, `source.reference` its Reference. References in `ref` count verses as the original does (English numbering); those on the base text as '
    + 'the base text does. The notes quote the unfoldingWord Literal Text in bold.';
  const declared = { [c.text]: TEXTS[c.text], ref: TEXTS.ref };
  const files = new Map(), bytes = new Map(), entries = [];
  const put = async (path, obj) => { const b = serialise(obj); files.set(path, obj); bytes.set(path, b); return sha256(b); };
  for (const chapter of [...byChapter.keys()].sort((a, b) => a - b)) {
    const list = byChapter.get(chapter), stem = `${low}${pad(chapter)}`, id = `${root}/${stem}.gilyon.json`;
    const around = new Set([chapter]);                       // a chapter of the base text can begin or end elsewhere
    for (const { annotation: { target: t } } of list) {
      for (const s of t.selector.items || [t.selector]) {
        const spot = s.ref.split(' ')[1];
        if (spot && t.text === c.text) for (const p of spot.split('-')) if (p.includes(':')) around.add(Number(p.split(':')[0]));
      }
      const f = t.fallback?.ref.split(' ')[1];
      if (f) for (const p of f.split('-')) if (p.includes(':')) around.add(Number(p.split(':')[0]));
    }
    const runs = [];                                         // neighbouring chapters as one range: a reference can cross from one to the next
    for (const n of [...around].sort((a, b) => a - b)) { if (runs.at(-1)?.[1] === n - 1) runs.at(-1)[1] = n; else runs.push([n, n]); }
    const covered = runs.map(([a, b]) => (a === b ? `${book} ${a}` : `${book} ${a}-${b}`));
    const ref = chapter === 0 ? book : covered.length === 1 ? covered[0] : covered;
    const title = `Translation Notes on ${chapter === 0 ? book : `${book} ${chapter}`}`;
    const doc = { gilyon: '0.1', conformsTo: 1, id, bodies: 'separate',
      meta: { title, description, ...credit, status: 'draft', source: { title: info.title, url: sourceUrl },
        generator: { name: 'adapters/js/unfoldingword.mjs (bcv-commons/gilyon)', type: 'Software', version: VERSION } },
      texts: declared, annotations: list.map((x) => x.annotation) };
    const path = `${info.folder}/${stem}.gilyon-bodies.json`, bodiesId = `${root}/${path}`;
    const bodies = { gilyon: '0.1', id: bodiesId, of: id, meta: { title, language: info.language, ...credit },
      entries: list.map(({ annotation, value }) => ({ annotation: annotation.id, body: [{ value, format: 'text/markdown' }] })) };
    entries.push({ path: `${stem}.gilyon.json`, id, books: [book], ref, annotations: list.length, sha256: await put(`${stem}.gilyon.json`, doc),
      bodies: { [info.language]: { path, id: bodiesId, entries: list.length, sha256: await put(path, bodies) } } });
  }
  const manifest = { gilyon: '0.1', id: root, title: { en: `${info.title} on ${book}` }, description, ...credit, texts: declared,
    sourceLanguage: info.language, languages: { [info.language]: { dir: info.folder } }, files: entries };
  await put('manifest.json', manifest);
  return { id: root, manifestUrl: `${root}/manifest.json`, manifest, files, bytes, report };
}

// ---------------------------------------------------------------- fetching

/** How Door43 addresses a revision: a commit, a release ('v93') or a branch. */
const revisionPath = (revision) => `${/^[0-9a-f]{40}$/.test(revision) ? 'commit' : /^v\d+$/.test(revision) ? 'tag' : 'branch'}/${revision}`;

/** Where Door43 says which release is the latest. */
export const releaseUrl = (dataset = 'en_tn') => `https://git.door43.org/api/v1/repos/unfoldingWord/${dataset}/releases/latest`;

/** The address of the notes of a book. */
export const notesUrl = (book, revision, dataset = 'en_tn') => `${DOOR43}/${dataset}/raw/${revisionPath(revision)}/tn_${book}.tsv`;

/** The address of the words of a chapter. */
export function wordsUrl(book, chapter) {
  const i = OT.indexOf(book);
  if (i < 0) return `${GREEK}/${book}/${pad(chapter)}.json`;
  const name = book === 'HOS' ? 'HOS' : book.replace(/[A-Z]+/, (s) => s[0] + s.slice(1).toLowerCase());   // 06-Jos, 09-1Sa, 28-HOS
  return `${HEBREW}/${String(i + 1).padStart(2, '0')}-${name}-${pad(chapter)}-lowfat.xml`;
}

const KEEP = 24;                                             // files kept in memory, per fetcher
const cache = new Map();                                     // fetcher -> url -> Promise

/** Let go of the files kept in memory. */
export function clearCache() { cache.clear(); }

function once(url, fetcher, shape) {
  if (!cache.has(fetcher)) cache.set(fetcher, new Map());
  const kept = cache.get(fetcher);
  if (!kept.has(url)) {
    kept.set(url, (async () => {
      const res = await fetcher(url);
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}${res.status === 404 && /tn_/.test(url) ? ' (no released notes on this book)' : ''}`);
      return shape(res);
    })().catch((e) => { kept.delete(url); throw e; }));
    for (const old of [...kept.keys()].slice(0, Math.max(0, kept.size - KEEP))) if (old !== NUMBERING && !old.endsWith('/latest')) kept.delete(old);
  }
  return kept.get(url);
}

/** Fetch the notes of a book, or of some chapters, with the words they are about, and convert them.
 *  chapters   English chapters. Give the ones you show: without them the words of the whole book are fetched.
 *  revision   a release ('v93'), by default the latest; a commit; or 'master', which also has the books unfoldingWord
 *             is still working on and has not released. */
export async function load({ dataset = 'en_tn', book, chapters = null, revision = null, fetcher = fetch }) {
  if (!DATASETS[dataset]) throw new Error(`unknown dataset ${dataset}: one of ${Object.keys(DATASETS).join(', ')}`);
  const c = corpus(book);
  if (!c) throw new Error(`no such book: ${book}`);
  if (!revision) revision = (await once(releaseUrl(dataset), fetcher, (r) => r.json())).tag_name;
  if (typeof revision !== 'string') throw new UnfoldingwordFormatError(`${releaseUrl(dataset)}: no tag_name`);
  const [notes, { map: verses }] = await Promise.all([once(notesUrl(book, revision, dataset), fetcher, (r) => r.text()),
    once(NUMBERING, fetcher, (r) => r.json())]);
  if (!verses) throw new UnfoldingwordFormatError(`${NUMBERING}: no map of verses`);
  const rows = notesOf(notes, `tn_${book}.tsv`).rows.filter((r) => !chapters || chapters.includes(r.chapter));
  const todo = baseChapters(rows, numbering(verses, book)).filter((n) => n <= chaptersOf(book)), words = new Map();
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let n; (n = todo.shift());) {
      words.set(n, await once(wordsUrl(book, n), fetcher, async (r) => (c.text === 'heb' ? hebrewWords(await r.text()) : greekWords(await r.json()))));
    }
  }));
  return convert({ dataset, book, chapters, notes, words, verses, revision });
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
