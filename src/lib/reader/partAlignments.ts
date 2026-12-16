/**
 * bcv-commons/part-alignments (made by bcv-commons/anaf, formerly
 * lexeme-aligner): for each edition, verse by verse, every PART of each
 * Hebrew or Greek word (stem, ending, prefix) linked to the words of the
 * translation. It replaces compact-alignments, frozen since 2026-11-23.
 * Card: https://huggingface.co/datasets/bcv-commons/part-alignments
 *
 *   _index/<BOOK>.json              per verse key ("JOS 1:1"): tokens [word
 *                                   id, lexeme, content, carrier unit] and
 *                                   unit_token (each unit's token); the
 *                                   units' kinds and letters are in
 *                                   <BOOK>_units.json, which the reader
 *                                   doesn't need (it folds parts to words)
 *   _index/<BOOK>_parts.json        the same in one file, up to 2026-12-09:
 *                                   read, pinned, where <BOOK>.json is not
 *                                   there yet
 *   <i>/<iso>/<edition>/<BOOK>_<fp8>.json
 *                                   one string per index verse, index order:
 *                                   "unit:span unit:span ..."
 *   <i>/<iso>/_fingerprints.txt     each edition's book and chapter text
 *                                   fingerprints; also, as "<dataset>/<layer
 *                                   id>" lines, the editions that have only a
 *                                   full-alignment layer
 *   <i>/<iso>/_editions.json        per edition: its verse map, tokenizer
 *                                   version and source index
 *   _index/_versification_*.json    verse key → the edition's verse, where
 *                                   they differ (the edition's `verse_map`)
 *
 * Which edition belongs to the text on screen is verified, never guessed:
 * the chapter's text fingerprint (tokenizer v3, vendored from
 * bcv-commons/bibles) must be the one the edition published. Span positions
 * count the verse's words as that same tokenizer cuts them.
 *
 * The verse keys are the source text's numbering. An edition's verse map is
 * named in its language's `_editions.json`; an edition missing there, or
 * made with another tokenizer version, gets no alignment rather than a
 * wrong one.
 *
 * Licence: CC BY 4.0, attribution bcv-commons; the Hebrew and Greek analysis
 * is MACULA (Clear Bible, CC BY 4.0).
 */

import type { ChapterVerse } from '../sofria';
import { fingerprints } from '../sofria/vendor/verse-text/text_fingerprint.mjs';
import { TOKENIZER_VERSION, tokenize } from '../sofria/vendor/verse-text/tokenize.js';

export const PART_ALIGNMENTS_URL = 'https://huggingface.co/datasets/bcv-commons/part-alignments/resolve/main';
/** Hex digits of a chapter fingerprint in `_fingerprints.txt`. */
const CHAPTER_FP_HEX = 5;

export const PART_ALIGNMENTS_CREDIT = 'Word alignments: bcv-commons/part-alignments (CC BY 4.0), on MACULA (Clear Bible, CC BY 4.0)';

/** [unit id, kind, text, token]: one part of a source word. */
export type PartUnit = [string, string, string, number];
/** [word id, lexeme, content (1/0), carrier unit]: one source word. */
export type PartToken = [string, string, number, number];

export interface PartsVerse {
    units: PartUnit[];
    tokens: PartToken[];
}

/** Verse key ("JOS 1:1") → its source words and their parts, in the
 *  dataset's order (the order the edition files follow). */
export type PartsIndex = Record<string, PartsVerse>;

const cache = new Map<string, Promise<unknown>>();
function cached<T>(key: string, load: () => Promise<T | null>): Promise<T | null> {
    let p = cache.get(key) as Promise<T | null> | undefined;
    if (!p) {
        p = load().catch(() => null);
        cache.set(key, p);
    }
    return p;
}

async function getJson<T>(url: string): Promise<T | null> {
    const res = await fetch(url);
    return res.ok ? ((await res.json()) as T) : null;
}

// ── Fingerprints: which edition is the text on screen ───────────────────────

/** One book's line in a `_fingerprints.txt`: its file hash and chapter
 *  fingerprints (first 5 hex). */
export interface BookFingerprints {
    fileHash: string;
    chapters: Map<number, string>;
}

/** edition → book code → its fingerprints. */
export type LanguageFingerprints = Map<string, Map<string, BookFingerprints>>;

/** Parse a `_fingerprints.txt`: "<edition> <BOOK> <file hash> <date>
 *  <chapter fp>…", the chapter fingerprints in chapter order, "n:xxxxx"
 *  where the sequence breaks. */
export function parseFingerprints(text: string): LanguageFingerprints {
    const editions: LanguageFingerprints = new Map();
    for (const line of text.split('\n')) {
        const [edition, book, fileHash, _date, ...fps] = line.trim().split(/\s+/);
        if (!edition || !book || !fileHash) continue;
        const chapters = new Map<number, string>();
        let chapter = 0;
        for (const fp of fps) {
            const [n, hex] = fp.includes(':') ? fp.split(':') : [String(chapter + 1), fp];
            chapter = Number(n);
            chapters.set(chapter, hex);
        }
        if (!editions.has(edition)) editions.set(edition, new Map());
        editions.get(edition)!.set(book, { fileHash, chapters });
    }
    return editions;
}

function languageFingerprints(iso: string): Promise<LanguageFingerprints | null> {
    return cached(`fp:${iso}`, async () => {
        const res = await fetch(`${PART_ALIGNMENTS_URL}/${iso[0]}/${iso}/_fingerprints.txt`);
        return res.ok ? parseFingerprints(await res.text()) : null;
    });
}

/** The chapter fingerprint (first 5 hex) of the verses a page shows: verse
 *  text by its first verse number (a "2-3" range counts under 2). Null when
 *  the chapter has no words at all. */
export async function chapterFingerprint(chapter: number, verses: ChapterVerse[]): Promise<string | null> {
    const byVerse = new Map<string, string>();
    for (const v of verses) {
        if (v.num == null) continue;
        const key = `${chapter}:${v.num}`;
        const prev = byVerse.get(key);
        byVerse.set(key, prev ? `${prev} ${v.text}` : v.text);
    }
    const { chapters } = await fingerprints(byVerse);
    return chapters[chapter]?.slice(0, CHAPTER_FP_HEX) ?? null;
}

/** The verses without the titles some begin with, as editions that don't
 *  count a psalm's title into verse 1 publish them; null when none does. */
export function withoutTitles(verses: ChapterVerse[]): ChapterVerse[] | null {
    if (!verses.some((v) => v.title)) return null;
    return verses.map((v) => (v.title ? { ...v, text: v.text.slice(v.title.length).trim() } : v));
}

/** The published edition whose text of the chapter is the one on screen,
 *  with the titles verses begin with or (`untitled`) without them. */
async function editionOnScreen(
    iso: string,
    bookCode: string,
    chapter: number,
    verses: ChapterVerse[],
    hint: string | null
): Promise<{ edition: PartsEdition; untitled: boolean } | null> {
    for (const text of [verses, withoutTitles(verses)]) {
        const fp = text && (await chapterFingerprint(chapter, text));
        const edition = fp ? await findPartsEdition(iso, bookCode, chapter, fp, hint) : null;
        if (edition) return { edition, untitled: text !== verses };
    }
    return null;
}

// ── Editions ────────────────────────────────────────────────────────────────

/** A language's `_editions.json`: edition → how to read it. */
type LanguageEditions = Record<
    string,
    { verse_map?: string | null; tokenizer_version?: number; index?: string }
>;

function languageEditions(iso: string): Promise<LanguageEditions | null> {
    return cached(`editions:${iso}`, () =>
        getJson<LanguageEditions>(`${PART_ALIGNMENTS_URL}/${iso[0]}/${iso}/_editions.json`)
    );
}

export interface PartsEdition {
    /** The edition's folder name (eng_BSB). */
    edition: string;
    /** Its book file (JOS_8dbdeb82.json). */
    file: string;
    /** `_index/_versification_….json`, the edition's verse map. */
    verseMap: string;
    /** The source index folder: "_index", or "_index-heb_scg". */
    index: string;
}

/** A part-alignments edition whose published text of this chapter is
 *  exactly the one on screen (fingerprint `fp`). When several match, `hint`
 *  (the source's own edition id) decides. Null when none does, or the match
 *  can't be read safely (unknown edition, another tokenizer). */
export async function findPartsEdition(
    iso: string,
    bookCode: string,
    chapter: number,
    fp: string,
    hint: string | null
): Promise<PartsEdition | null> {
    const [fps, known] = await Promise.all([languageFingerprints(iso), languageEditions(iso)]);
    if (!fps || !known) return null;
    const matching: PartsEdition[] = [];
    for (const [edition, books] of fps) {
        const book = books.get(bookCode);
        const row = known[edition];
        if (book?.chapters.get(chapter) !== fp || !row?.verse_map) continue;
        if (row.tokenizer_version !== TOKENIZER_VERSION) continue;
        matching.push({
            edition,
            file: `${bookCode}_${book.fileHash}.json`,
            verseMap: row.verse_map,
            index: row.index ?? '_index'
        });
    }
    // Editions on another source index (the Hebrew New Testament) last.
    matching.sort((a, b) => Number(a.index !== '_index') - Number(b.index !== '_index'));
    const plain = (e: string) => e.split('+')[0];
    return (
        matching.find((m) => hint && (plain(m.edition) === hint || plain(m.edition) === `${iso}_${hint}`)) ??
        matching[0] ??
        null
    );
}

/** The editions with only a full-alignment layer ("<dataset>/<layer id>"
 *  lines of the language's fingerprints) whose text of this chapter is the
 *  one on screen. */
export async function findLayerOnlyEditions(
    iso: string,
    bookCode: string,
    chapter: number,
    fp: string
): Promise<Array<{ edition: string; file: string }>> {
    const fps = await languageFingerprints(iso);
    const out: Array<{ edition: string; file: string }> = [];
    for (const [edition, books] of fps ?? []) {
        if (!edition.includes('/')) continue;
        const book = books.get(bookCode);
        if (book?.chapters.get(chapter) === fp) out.push({ edition, file: `${bookCode}_${book.fileHash}.json` });
    }
    return out;
}

/** The last revision with the old one-file index (`<BOOK>_parts.json`),
 *  before it was split (2026-12-10). */
const OLD_INDEX_REVISION = 'ba87e308bbcb58e8a51f563c9b6faa933e939156';

/** One verse of the new index (`<BOOK>.json`). */
interface SplitIndexVerse {
    tokens: PartToken[];
    unit_token: number[];
}

/** The new index in the reader's shape: each unit is known by its token
 *  only, which is all folding to words needs (unit ids, kinds and letters
 *  stay in `<BOOK>_units.json`). Null when it isn't in that layout. */
export function fromSplitIndex(raw: Record<string, SplitIndexVerse> | null): PartsIndex | null {
    if (!raw) return null;
    const out: PartsIndex = {};
    for (const [key, v] of Object.entries(raw)) {
        if (!Array.isArray(v?.tokens) || !Array.isArray(v?.unit_token)) return null;
        out[key] = { tokens: v.tokens, units: v.unit_token.map((t): PartUnit => ['', '', '', t]) };
    }
    return out;
}

/** A book's source index, shared by every edition on that index: the split
 *  layout's `<BOOK>.json`, else the old `<BOOK>_parts.json` (pinned). */
export function partsIndex(bookCode: string, index = '_index'): Promise<PartsIndex | null> {
    return cached(`index:${index}:${bookCode}`, async () => {
        const split = fromSplitIndex(
            await getJson<Record<string, SplitIndexVerse>>(`${PART_ALIGNMENTS_URL}/${index}/${bookCode}.json`).catch(() => null)
        );
        if (split) return split;
        return getJson<PartsIndex>(
            `${PART_ALIGNMENTS_URL.replace(/\/resolve\/main$/, `/resolve/${OLD_INDEX_REVISION}`)}/${index}/${bookCode}_parts.json`
        );
    });
}

function verseMapFile(name: string): Promise<Record<string, string> | null> {
    return cached(`map:${name}`, async () => {
        const j = await getJson<{ map?: Record<string, string> }>(`${PART_ALIGNMENTS_URL}/_index/${name}`);
        return j?.map ?? null;
    });
}

// ── One chapter ─────────────────────────────────────────────────────────────

/** Source verse key → the verse in English Bibles' numbering, where they
 *  differ ("PSA 3:2" → "PSA 3:1"). */
export const englishVerseMap = () => verseMapFile('_versification_eng.json');

/** Target word positions of a span: `5`, `5-7`, `5,9`, `1,4-5`, an ordered
 *  list `L3,1,2`; `_`, `!` and `~` give none. */
export function decodeSpan(span: string): number[] {
    const out: number[] = [];
    for (const part of span.replace(/^L/, '').split(',')) {
        const m = /^(\d+)(?:-(\d+))?$/.exec(part);
        if (!m) continue;
        const lo = Number(m[1]);
        const hi = m[2] === undefined ? lo : Number(m[2]);
        for (let i = lo; i <= hi; i++) out.push(i);
    }
    return out;
}

/** One verse's links: unit (its position in the verse's `units`) → target
 *  word positions. Units with no target word are left out. */
export function parseLinks(line: string): Map<number, number[]> {
    const links = new Map<number, number[]>();
    for (const entry of (line ?? '').split(' ')) {
        const m = /^(\d+):(.+)$/.exec(entry);
        if (!m) continue;
        const positions = decodeSpan(m[2]);
        if (positions.length) links.set(Number(m[1]), positions);
    }
    return links;
}

export interface PartsVerseLinks {
    /** The source verse key ("JOS 1:1"). */
    key: string;
    /** Its position in the index (and in every edition file of the book). */
    position: number;
    source: PartsVerse;
    links: Map<number, number[]>;
}

export interface ChapterParts {
    edition: PartsEdition;
    /** The edition's verse number in this chapter → its source verse(s). */
    verses: Map<number, PartsVerseLinks[]>;
    /** The edition's verse map (source key → its own), where they differ. */
    map?: Record<string, string>;
    /** Verses that begin with a title the edition doesn't count: their word
     *  positions are already moved past it. */
    titled?: Set<number>;
}

/** The chapters a page draws on, as the source text and as English Bibles
 *  number them. */
export interface ChapterNumbers {
    source: number[];
    english: number[];
}

const placeOf = (key: string) => {
    const m = /^\S+ (\d+):/.exec(key);
    return m ? Number(m[1]) : null;
};

/** The chapters `chapter` of an edition draws on, from its verse map and
 *  the English one: Malachi 3 as the Hebrew counts is English 3 and 4.
 *  Always holds `chapter` itself, which may turn out to have no verse here. */
export function numbersFrom(
    book: string,
    chapter: number,
    own: Record<string, string>,
    english: Record<string, string>
): ChapterNumbers {
    const source = new Set([chapter]);
    const eng = new Set([chapter]);
    for (const key of new Set([...Object.keys(own), ...Object.keys(english)])) {
        if (!key.startsWith(`${book} `) || placeOf(own[key] ?? key) !== chapter) continue;
        const s = placeOf(key);
        const e = placeOf(english[key] ?? key);
        if (s) source.add(s);
        if (e) eng.add(e);
    }
    const sorted = (s: Set<number>) => [...s].sort((a, b) => a - b);
    return { source: sorted(source), english: sorted(eng) };
}

/** The same for the text on screen; the chapter alone when no published
 *  edition has exactly this text. */
export async function chapterNumbers(
    iso: string,
    bookCode: string,
    chapter: number,
    verses: ChapterVerse[],
    hint: string | null
): Promise<ChapterNumbers> {
    const edition = (await editionOnScreen(iso, bookCode, chapter, verses, hint))?.edition;
    const [own, english] = edition ? await Promise.all([verseMapFile(edition.verseMap), englishVerseMap()]) : [null, null];
    return own && english ? numbersFrom(bookCode, chapter, own, english) : { source: [chapter], english: [chapter] };
}

/**
 * The part alignments of the chapter on screen, by the edition's own verse
 * numbers (its verse map applied). Null when no published edition has
 * exactly this text.
 */
export async function getChapterParts(
    iso: string,
    bookCode: string,
    chapter: number,
    verses: ChapterVerse[],
    hint: string | null
): Promise<ChapterParts | null> {
    const found = await editionOnScreen(iso, bookCode, chapter, verses, hint);
    if (!found) return null;
    const { edition } = found;
    // Verse → the words of the title before its first word.
    const titles = new Map<number, number>();
    if (found.untitled) for (const v of verses) if (v.title && v.num != null) titles.set(v.num, (tokenize(v.title) as string[]).length);
    const [index, lines, map] = await Promise.all([
        partsIndex(bookCode, edition.index),
        cached(`book:${iso}:${edition.edition}:${edition.file}`, () =>
            getJson<string[]>(`${PART_ALIGNMENTS_URL}/${iso[0]}/${iso}/${edition.edition}/${edition.file}`)
        ),
        verseMapFile(edition.verseMap)
    ]);
    if (!index || !lines || !map) return null;

    const out = new Map<number, PartsVerseLinks[]>();
    Object.keys(index).forEach((key, i) => {
        // The verse of the edition these words are in: the map's, else the
        // key's own; "…:title" means the edition doesn't number it.
        const target = map[key] ?? key;
        const m = /^\S+ (\d+):(\d+)$/.exec(target);
        if (!m || Number(m[1]) !== chapter) return;
        const verse = Number(m[2]);
        const list = out.get(verse) ?? [];
        const links = parseLinks(lines[i]);
        const skip = titles.get(verse);
        if (skip) for (const [unit, at] of links) links.set(unit, at.map((p) => p + skip));
        list.push({ key, position: i, source: index[key], links });
        out.set(verse, list);
    });
    return { edition, verses: out, map, ...(titles.size ? { titled: new Set(titles.keys()) } : {}) };
}

// ── Reading a verse ─────────────────────────────────────────────────────────

/** The target word positions the given source WORDS (MACULA ids, with or
 *  without Gilyon's "o"/"n" prefix) are linked to, by the word view: a word's
 *  positions are its carrier part's, plus those its other parts link that no
 *  other word's carrier claims (the dataset's `fold` rule). Empty when none
 *  of the words is in the verse or none is linked. */
export function positionsOfWords(v: PartsVerseLinks, wordIds: string[]): number[] {
    const folded = foldWords(v);
    const want = new Set(wordIds.map((w) => w.replace(/^[a-z]/, '')));
    const out = new Set<number>();
    v.source.tokens.forEach((t, i) => {
        if (want.has(t[0])) for (const p of folded[i]) out.add(p);
    });
    return [...out].sort((a, b) => a - b);
}

/** Per source word (index into `tokens`), its target positions by the
 *  `fold` rule. */
export function foldWords(v: PartsVerseLinks): number[][] {
    const { units, tokens } = v.source;
    const claimedBy = new Map<number, number>();
    tokens.forEach((t, i) => {
        for (const p of v.links.get(t[3]) ?? []) if (!claimedBy.has(p)) claimedBy.set(p, i);
    });
    const words: number[][] = tokens.map((t) => [...(v.links.get(t[3]) ?? [])]);
    units.forEach((u, unitIdx) => {
        const word = u[3];
        if (tokens[word]?.[3] === unitIdx) return;
        for (const p of v.links.get(unitIdx) ?? []) {
            const owner = claimedBy.get(p);
            if ((owner === undefined || owner === word) && !words[word].includes(p)) words[word].push(p);
        }
    });
    return words.map((w) => w.sort((a, b) => a - b));
}

/** Positions as a compact span string: "3-5,7". */
export function encodeSpan(positions: number[]): string {
    const out: string[] = [];
    for (let i = 0; i < positions.length; ) {
        let j = i;
        while (j + 1 < positions.length && positions[j + 1] === positions[j] + 1) j++;
        out.push(i === j ? String(positions[i]) : `${positions[i]}-${positions[j]}`);
        i = j + 1;
    }
    return out.join(',');
}

/** The whole-word view of one verse in compact-alignments' shape: content
 *  words by their rank among the content words, function words by their
 *  rank among the function words, with the lexemes in the same order. */
export function compactView(v: PartsVerseLinks): { compact: string; fn: string; lexemes: string[]; fnLexemes: string[] } {
    const folded = foldWords(v);
    const compact: string[] = [];
    const fn: string[] = [];
    const lexemes: string[] = [];
    const fnLexemes: string[] = [];
    v.source.tokens.forEach((t, i) => {
        const content = t[2] === 1;
        const ord = content ? lexemes.length : fnLexemes.length;
        (content ? lexemes : fnLexemes).push(t[1]);
        if (folded[i].length) (content ? compact : fn).push(`${ord}:${encodeSpan(folded[i])}`);
    });
    return { compact: compact.join(' '), fn: fn.join(' '), lexemes, fnLexemes };
}
