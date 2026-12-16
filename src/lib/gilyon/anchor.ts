/**
 * Placing Gilyon annotations on the words of the translation on screen.
 *
 * A Gilyon annotation names Hebrew or Greek words (MACULA ids). Where
 * bcv-commons/part-alignments has an alignment of exactly this text (its
 * chapter fingerprint, see ../reader/partAlignments.ts), those words lead to
 * word positions in the verse: an annotation is then shown on its words.
 * Without one, or when anything doesn't fit, it stays at its verse; nothing
 * is placed more precisely than its anchor allows:
 *
 *  - Words and Range (or several, a Composite): the words the source words
 *    are linked to;
 *  - Point (between two words): after the words its `after` word is linked
 *    to, only for anchoring tiers high and medium;
 *  - Passage, or a word no alignment link reaches: the verse.
 *
 * The verse itself also follows the edition's verse map: an anchor's verse
 * numbers are the Hebrew/Greek text's, which the translation can number
 * differently. A note tied to verses only may count them as English Bibles
 * do (`english`): it goes by way of the source verse.
 */

import type { ChapterVerse } from '../sofria';
import {
    chapterNumbers,
    englishVerseMap,
    getChapterParts,
    numbersFrom,
    partsIndex,
    positionsOfWords,
    type ChapterNumbers,
    type ChapterParts,
    type PartsVerseLinks
} from '../reader/partAlignments';
import { loadCatalogue, type ChapterAnnotations } from './load';
import { GILYON_NEAR_LANGUAGES, GREEK_NT } from './config';
import { draftFor, fetchDraftWordLinks, isPublishedChapter } from '../bw/drafts';
import type { GilyonItem, SpeechInfo, SpeechSpan } from './model';
import { parseRef } from './refs';
import { tokenize } from '../sofria/vendor/verse-text/tokenize.js';

const strip = (id: string) => id.replace(/^[a-z]/, '');

/** Positions of every source word from `first` to `last` (one verse). */
function rangePositions(v: PartsVerseLinks, first: string, last: string): number[] {
    const ids = v.source.tokens.map((t) => t[0]);
    const a = ids.indexOf(strip(first));
    const b = ids.indexOf(strip(last));
    if (a < 0 || b < a) return [];
    return positionsOfWords(v, ids.slice(a, b + 1));
}

/** How far on a swapped neighbour may be for a point to move past it. */
const SWAP_REACH = 2;

/**
 * The translation word a point follows: the place between the source words
 * `after` and `before`. Null when the translation has no such place.
 *
 *  - Where it has the two the other way round, there is none.
 *  - Where it has swapped `after` with the source word before it ("servant-of
 *    Moses" → "Moses' servant"), the point follows both, never between them.
 */
function pointPlace(v: PartsVerseLinks, after: string, before?: string): number | null {
    const at = positionsOfWords(v, [after]);
    if (!at.length) return null;
    let last = at[at.length - 1];
    const ids = v.source.tokens.map((t) => t[0]);
    const prev = ids[ids.indexOf(strip(after)) - 1];
    if (prev) {
        const swapped = positionsOfWords(v, [prev]).filter((p) => p > last && p <= last + SWAP_REACH);
        if (swapped.length) last = swapped[swapped.length - 1];
    }
    const next = before ? positionsOfWords(v, [before]) : [];
    return next.length && next[0] <= last ? null : last;
}

/** Where one item goes, by the alignment; null to leave it at its verse. */
export function placeItem(
    item: GilyonItem,
    byKey: Map<string, { verse: number; links: PartsVerseLinks }>,
    book: string
): GilyonItem['placed'] | null {
    if (item.verse == null || item.chapter == null) return null;
    const at = byKey.get(`${book} ${item.chapter}:${item.verse}`);
    if (!at) return null;
    const ids = item.sourceIds;
    let positions: number[] = [];
    let point = false;
    if (ids.words?.length) positions = positionsOfWords(at.links, ids.words);
    else if (ids.first && ids.last) positions = rangePositions(at.links, ids.first, ids.last);
    else if (ids.parts) {
        const all = ids.parts.flatMap((p) =>
            p.words?.length ? positionsOfWords(at.links, p.words) : p.first && p.last ? rangePositions(at.links, p.first, p.last) : []
        );
        positions = [...new Set(all)].sort((a, b) => a - b);
    }
    else if (ids.after && item.anchoring.tier !== 'low') {
        const place = pointPlace(at.links, ids.after, ids.before);
        if (place != null) {
            positions = [place];
            point = true;
        }
    }
    return { verse: at.verse, positions, point };
}

/** Verses as English Bibles count them → the source verse, where the two
 *  differ, from the map of the other direction. A psalm's title has no
 *  number there. */
export function fromEnglish(map: Record<string, string>): (key: string) => string | null {
    const back = new Map<string, string>();
    for (const [source, english] of Object.entries(map)) if (!back.has(english)) back.set(english, source);
    // (A key the map moves elsewhere is not itself the English verse.)
    return (key) => back.get(key) ?? (key in map ? null : key);
}

/** Does a note that begins in an earlier chapter run into this one
 *  ("PSA 20:1-24:10" in 22)? It is then listed with the chapter's notes. */
export function runsInto(item: GilyonItem, chapter: number): boolean {
    const r = parseRef(item.ref ?? '');
    return r?.chapter != null && r.chapter < chapter && (r.endChapter ?? r.chapter) >= chapter;
}

/** Is a source verse in another chapter of the Bible on screen? */
export type Elsewhere = (key: string) => boolean;

/** An item counted in English verses, at the verse the Bible on screen has
 *  for it in chapter `screen`; null when that verse is in another chapter
 *  here. A note on a whole chapter goes where the chapter's first verse is. */
export function placeEnglish(
    item: GilyonItem,
    byKey: Map<string, { verse: number }>,
    book: string,
    source: (key: string) => string | null,
    screen: number,
    elsewhere: Elsewhere
): GilyonItem | null {
    if (item.chapter == null) return item;
    const key = `${book} ${item.chapter}:${item.verse ?? 1}`;
    const from = source(key);
    const at = from ? byKey.get(from) : undefined;
    if (!at) {
        // A verse the alignment doesn't know stays at its own number.
        if (runsInto(item, screen)) return item;
        return item.chapter === screen && (!from || (from === key && !elsewhere(from))) ? item : null;
    }
    if (item.verse == null) return item;
    const shift = at.verse - item.verse;
    if (!shift && item.chapter === screen) return item;
    const m = /^(\d+)-(\d+)$/.exec(item.verseSpan ?? '');
    return {
        ...item,
        chapter: screen,
        verse: at.verse,
        verseSpan: m ? `${+m[1] + shift}-${+m[2] + shift}` : item.verseSpan
    };
}

/** Verse key of a source word id ("o060010020011" → "JOS 1:2"). */
function keyOfId(id: string, book: string): string {
    const s = strip(id);
    return `${book} ${Number(s.slice(2, 5))}:${Number(s.slice(5, 8))}`;
}

/** A source verse as one number, for order: chapter 2 verse 5 → 2005. */
const order = (chapter: number, verse: number) => chapter * 1000 + verse;
const orderOfId = (id: string) => Number(strip(id).slice(2, 8));
const orderOfKey = (key: string) => {
    const m = /(\d+):(\d+)$/.exec(key);
    return m ? order(Number(m[1]), Number(m[2])) : 0;
};

/**
 * A speech's words in the translation, verse by verse: in its first verse
 * from the first word its own first word or any after it is linked to, in
 * its last up to the last word linked to its last word or any before it,
 * the verses between whole. Only the verses on the page. A verse the
 * alignment has no key for is left out (the page then finds the speech's
 * edges itself, dom.ts).
 */
export function speechSpans(item: GilyonItem, byKey: ByKey): SpeechSpan[] {
    const { first, last } = item.sourceIds;
    if (!first || !last) return [];
    const a = strip(first);
    const b = strip(last);
    const out: SpeechSpan[] = [];
    const on = [...byKey].map(([key, at]) => ({ n: orderOfKey(key), at })).sort((x, y) => x.n - y.n);
    for (const { n, at } of on) {
        if (n < orderOfId(first) || n > orderOfId(last)) continue;
        const ids = at.links.source.tokens.map((t) => t[0]).filter((id) => id >= a.slice(0, id.length) && id <= b.slice(0, id.length));
        const pos = positionsOfWords(at.links, ids);
        const isFirst = n === orderOfId(first);
        const isLast = n === orderOfId(last);
        if (!pos.length && (isFirst || isLast)) continue;
        out.push({ verse: at.verse, from: isFirst ? pos[0] : null, to: isLast ? pos[pos.length - 1] : null });
    }
    return out;
}

/** The verses of the page a speech is in, from its reference: 0 and 999
 *  where it began before the page or runs on after it. Null when none of
 *  its verses is on the page. */
export function versesHere(item: GilyonItem, byKey: Map<string, { verse: number }>): { first: number; last: number } | null {
    const r = parseRef(item.ref);
    if (r?.chapter == null || r.verse == null) return null;
    const start = order(r.chapter, r.verse);
    const end = order(r.endChapter ?? r.chapter, r.endVerse ?? r.verse);
    const page = [...byKey].map(([key, at]) => ({ n: orderOfKey(key), verse: at.verse })).sort((x, y) => x.n - y.n);
    const on = page.filter(({ n }) => n >= start && n <= end);
    if (!on.length) return null;
    const head = on[0];
    const tail = on[on.length - 1];
    return {
        first: head.n === start || page[0].n < start ? head.verse : 0,
        last: tail.n === end || page[page.length - 1].n > end ? tail.verse : 999
    };
}

type ByKey = Map<string, { verse: number; links: PartsVerseLinks }>;

/** Where each token the alignment counts is in a verse's text. */
function tokenSpans(text: string): Array<[number, number]> {
    const out: Array<[number, number]> = [];
    let at = 0;
    for (const t of tokenize(text) as string[]) {
        const i = text.indexOf(t, at);
        if (i < 0) break;
        out.push([i, i + t.length]);
        at = i + t.length;
    }
    return out;
}

/**
 * The translation's words for some Hebrew words, as its text has them: the
 * words each is linked to, runs of them a few words apart cut from the verse
 * as they stand (a hyphen or "and" between kept). Null where none is linked.
 * After bcv-commons/gilyon examples/code/js/speakers_in_edition.mjs.
 */
export function renderedWords(
    wordIds: string[],
    byKey: ByKey,
    book: string,
    texts: Map<number, string>
): string | null {
    const byVerse = new Map<number, Set<number>>();
    for (const w of wordIds) {
        const at = byKey.get(keyOfId(w, book));
        if (!at) continue;
        const set = byVerse.get(at.verse) ?? new Set<number>();
        for (const p of positionsOfWords(at.links, [w])) set.add(p);
        byVerse.set(at.verse, set);
    }
    const out: string[] = [];
    for (const [verse, set] of byVerse) {
        const text = texts.get(verse);
        if (!set.size || !text) continue;
        const spans = tokenSpans(text);
        const runs: Array<[number, number]> = [];
        for (const p of [...set].sort((a, b) => a - b)) {
            const last = runs[runs.length - 1];
            if (last && p - last[1] <= 4) last[1] = p;
            else runs.push([p, p]);
        }
        for (const [a, b] of runs) if (spans[a] && spans[b]) out.push(text.slice(spans[a][0], spans[b][1]));
    }
    return out.join(' ').replace(/^[\s,.;:“”„"'’‘«»]+|[\s,.;:“”„"'’‘«»]+$/g, '') || null;
}

/** A speaker's or hearer's name in the Bible's own words: how it names
 *  the same person elsewhere in the chapter (the most frequent; for a
 *  named person, or when the words naming them here are not linked), else
 *  its words for the words naming them here, else a label in its language. */
function localName(
    who: { entity: string | null; named: boolean; words: string[]; labels: Record<string, string> },
    render: (ids: string[]) => string | null,
    mentions: Map<string, string[]> | undefined,
    lang: string | null,
    /** A hearer: the words naming them at a speech are mostly a pronoun
     *  ("to him"), so their name in the chapter comes first. */
    hearer = false
): string | null {
    const here = who.words.length ? render(who.words) : null;
    const elsewhere = who.entity ? mentions?.get(who.entity) : undefined;
    if (elsewhere?.length && (who.named || hearer || !here)) {
        const seen = new Map<string, number>();
        for (const w of elsewhere) {
            const r = render([w]);
            if (r) seen.set(r, (seen.get(r) ?? 0) + 1);
        }
        if (seen.size) return [...seen].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
    }
    if (here) return here;
    return (lang && who.labels[lang]) || null;
}

/** A speech's speaker and hearer named in the Bible's own words. */
function localNames(s: SpeechInfo, render: (ids: string[]) => string | null, data: ChapterAnnotations): SpeechInfo {
    // (Then the words giving their proper name, when in this chapter.)
    const speakerLocal =
        localName(
            { entity: s.speakerEntity, named: s.speakerNamed, words: s.speakerWords, labels: s.speakerLabels },
            render,
            data.mentions,
            data.lang
        ) ??
        (s.speakerNameWords?.length ? render(s.speakerNameWords) : null) ??
        // (Before a Hebrew name: a pronoun or verb that refers to them.)
        (s.speakerWeakWords?.length ? render(s.speakerWeakWords) : null);
    const hearerLocal =
        s.hearerWords.length || s.hearerEntity
            ? localName(
                  { entity: s.hearerEntity, named: s.hearerNamed, words: s.hearerWords, labels: s.hearerLabels },
                  render,
                  data.mentions,
                  data.lang,
                  true
              )
            : null;
    return { ...s, speakerLocal, hearerLocal };
}

/** The chapter's items with their places in the translation, where an
 *  alignment gives them. The input is left as it was. `texts`: the verse
 *  texts the alignment was checked on, by verse, for names in its words.
 *  `english`: the source verse of a verse counted as in English Bibles. */
export function placeItems(
    data: ChapterAnnotations,
    parts: ChapterParts,
    texts?: Map<number, string>,
    english?: (key: string) => string | null
): ChapterAnnotations {
    // Hebrew/Greek verse key → the edition's verse and its links.
    const byKey = new Map<string, { verse: number; links: PartsVerseLinks }>();
    for (const [verse, list] of parts.verses) for (const links of list) byKey.set(links.key, { verse, links });
    const elsewhere: Elsewhere = (key) => {
        const m = /(\d+):\d+$/.exec(parts.map?.[key] ?? key);
        return !!m && Number(m[1]) !== data.chapter;
    };
    // A person or place known by a Hebrew name only: the Bible's own word
    // for it, the most frequent of the chapter's explicit mentions (else
    // of this word, when it is one).
    const entityNames = new Map<string, string | null>();
    const localEntity = (item: GilyonItem): GilyonItem => {
        if (item.kind !== 'entity' || !item.labelHbo || !item.entityId || !texts) return item;
        if (!entityNames.has(item.entityId)) {
            const seen = new Map<string, number>();
            for (const w of data.mentions?.get(item.entityId) ?? []) {
                const r = renderedWords([w], byKey, data.book, texts);
                if (r) seen.set(r, (seen.get(r) ?? 0) + 1);
            }
            entityNames.set(item.entityId, seen.size ? [...seen].reduce((a, b) => (b[1] > a[1] ? b : a))[0] : null);
        }
        const name = entityNames.get(item.entityId);
        return name ? { ...item, label: name, labelHbo: false } : item;
    };
    const items = data.items.flatMap((item): GilyonItem | GilyonItem[] => {
        // (Notes of a neighbouring chapter are loaded where this Bible
        // divides the text differently: only what is on this page stays.)
        const here = item.chapter == null || item.chapter === data.chapter;
        if (parts.edition.index !== '_index') return here ? item : [];
        if (item.english)
            return english ? (placeEnglish(item, byKey, data.book, english, data.chapter, elsewhere) ?? []) : here ? item : [];
        // A speech is tinted, not marked word by word; its speaker and hearer
        // are named in the Bible's own words where it can be done.
        if (item.speech?.role === 'quotation') {
            const verses = versesHere(item, byKey);
            if (!verses && (!here || elsewhere(`${data.book} ${item.chapter}:${item.verse}`))) return [];
            const spans = speechSpans(item, byKey);
            const render = (ids: string[]) => (texts ? renderedWords(ids, byKey, data.book, texts) : null);
            const speech = localNames(item.speech, render, data);
            return {
                ...item,
                speech,
                ...(verses ? { here: verses, chapter: data.chapter, verse: verses.first || 1 } : {}),
                ...(spans.length ? { speechSpans: spans } : {})
            };
        }
        const named = localEntity(item);
        const placed = placeItem(named, byKey, data.book);
        // A psalm's title, which the Hebrew counts as a verse or two and this
        // Bible doesn't, is at its first verse.
        if (!placed && parts.map?.[`${data.book} ${item.chapter}:${item.verse}`] === `${data.book} ${data.chapter}:title`)
            return { ...named, chapter: data.chapter, verse: 1, verseSpan: null };
        if (!placed) return here && (item.verse == null || !elsewhere(`${data.book} ${item.chapter}:${item.verse}`)) ? named : [];
        // The verse follows the edition's numbering even when no word does,
        // and the chapter with it (Hebrew Joel 4 is an English Bible's 3).
        return { ...named, placed, chapter: data.chapter, verse: placed.verse };
    });
    return { ...data, items: nameBySpeaker(items), aligned: parts.edition.edition };
}

/** One name per speaker in a chapter. A speech whose speaker the Bible's
 *  words don't name here gets the name they have in the chapter's other
 *  speeches (the same speaker id): the most frequent, the first on a tie.
 *  A speaker not marked as a named person is called that in all of them:
 *  the words naming them at each speech vary ("the woman", "she"). */
export function nameBySpeaker(items: GilyonItem[]): GilyonItem[] {
    const seen = new Map<string, Map<string, number>>();
    for (const i of items) {
        const s = i.speech;
        if (!s?.speakerId || !s.speakerLocal) continue;
        const names = seen.get(s.speakerId) ?? new Map<string, number>();
        names.set(s.speakerLocal, (names.get(s.speakerLocal) ?? 0) + 1);
        seen.set(s.speakerId, names);
    }
    return items.map((i) => {
        const s = i.speech;
        const names = s?.speakerId && (!s.speakerLocal || !s.speakerNamed) ? seen.get(s.speakerId) : undefined;
        if (!s || !names) return i;
        const speakerLocal = [...names].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
        return speakerLocal === s.speakerLocal ? i : { ...i, speech: { ...s, speakerLocal } };
    });
}

/** The word alignment of the text on screen, or null: a draft's own, except
 *  for a chapter of the published text joined with it, which is found among
 *  its language's editions. */
export async function partsOnScreen(
    iso: string,
    book: string,
    chapter: number,
    verses: ChapterVerse[],
    hint: string | null
): Promise<ChapterParts | null> {
    const draft = draftFor(iso);
    const published = !!draft && isPublishedChapter(draft, book, chapter);
    return draft && !published
        ? await draftParts(draft.code, await fetchDraftWordLinks(draft, book, chapter, verses).catch(() => null), book, chapter)
        : await getChapterParts(published ? draft!.language : iso, book, chapter, verses, hint).catch(() => null);
}

/** The chapters to load notes of for the text on screen. */
export async function numbersOnScreen(
    iso: string,
    book: string,
    chapter: number,
    verses: ChapterVerse[],
    hint: string | null
): Promise<ChapterNumbers> {
    const draft = draftFor(iso);
    if (draft && !isPublishedChapter(draft, book, chapter)) {
        // A draft counts as the Hebrew does.
        const map = await englishVerseMap().catch(() => null);
        return map ? numbersFrom(book, chapter, {}, map) : { source: [chapter], english: [chapter] };
    }
    return chapterNumbers(draft?.language ?? iso, book, chapter, verses, hint).catch(() => ({ source: [chapter], english: [chapter] }));
}

/** Place a chapter's annotations on the words of the text on screen.
 *  `verses` is that text (chapterVerses), `hint` its source edition id. */
export async function anchorAnnotations(
    data: ChapterAnnotations,
    iso: string,
    verses: ChapterVerse[],
    hint: string | null
): Promise<ChapterAnnotations> {
    if (!data.items.some((i) => i.verse != null)) return data;
    const parts = await partsOnScreen(iso, data.book, data.chapter, verses, hint);
    // The language's usual words for names the Bible's own text didn't give.
    const language = draftFor(iso)?.language ?? iso;
    if (!parts)
        return glossNames({ ...data, items: data.items.filter((i) => i.chapter == null || i.chapter === data.chapter || runsInto(i, data.chapter)) }, language);
    // The verse texts (a verse set as poetry is in parts: joined).
    const texts = new Map<number, string>();
    for (const v of verses) if (v.num != null) texts.set(v.num, texts.has(v.num) ? `${texts.get(v.num)} ${v.text}` : v.text);
    const map = data.items.some((i) => i.english) ? await englishVerseMap().catch(() => null) : null;
    return glossNames(placeItems(data, parts, texts, map ? fromEnglish(map) : undefined), language);
}

// ── Names from the language's Bibles ────────────────────────────────────────

const LEXEME_GLOSSES = 'https://huggingface.co/datasets/bcv-commons/lexeme-alignments/resolve/main';
const glossCache = new Map<string, Promise<Map<string, string[]> | null>>();

/** Lexeme ("hbo:4872") → its renderings in the Bibles of a language, the
 *  commonest first (bcv-commons/lexeme-alignments `iso=<iso>/top.json`, by
 *  anaf, CC0), or null when the language has no table. Once per visit. */
export function lexemeRenderings(iso: string): Promise<Map<string, string[]> | null> {
    let p = glossCache.get(iso);
    if (!p) {
        p = fetch(`${LEXEME_GLOSSES}/iso=${iso}/top.json`)
            .then(async (res) => {
                if (!res.ok) return null;
                const top = (await res.json()) as { lexemes?: Record<string, Array<[string, number]>> };
                const out = new Map<string, string[]>();
                for (const [lx, r] of Object.entries(top.lexemes ?? {})) if (r.length) out.set(lx, r.map(([w]) => w));
                return out;
            })
            .catch(() => null);
        glossCache.set(iso, p);
    }
    return p;
}

/** The commonest rendering of each lexeme. */
async function lexemeGlosses(iso: string): Promise<Map<string, string> | null> {
    const all = await lexemeRenderings(iso);
    return all && new Map([...all].map(([lx, r]) => [lx, r[0]]));
}

/** The first table there is: the language's own, else a close language's
 *  (config near_languages). */
async function glossesFor(iso: string): Promise<Map<string, string> | null> {
    const own = await lexemeGlosses(iso);
    if (own) return own;
    const near = GILYON_NEAR_LANGUAGES[iso] ?? [];
    if (!near.length) return null;
    const { twoLetter } = await loadCatalogue();
    for (const two of near) {
        const three = Object.entries(twoLetter).find(([, t]) => t === two)?.[0];
        const table = three ? await lexemeGlosses(three) : null;
        if (table) return table;
    }
    return null;
}

/** A name as the language's Bibles usually word these Hebrew or Greek words
 *  (the words that carry meaning; the tables are lower case, so the first
 *  letter is raised). Null when a word has no rendering. */
export function glossOf(
    wordIds: string[],
    lexemeOf: Map<string, { lexeme: string; content: boolean }>,
    glosses: Map<string, string>,
    prefix: string
): string | null {
    const known = wordIds.map((w) => lexemeOf.get(strip(w))).filter((t): t is { lexeme: string; content: boolean } => !!t);
    const naming = known.some((t) => t.content) ? known.filter((t) => t.content) : known;
    const out: string[] = [];
    for (const t of naming) {
        const g = glosses.get(prefix + t.lexeme);
        if (!g) return null;
        if (!out.includes(g)) out.push(g);
    }
    return out.length ? out.map((g) => g.charAt(0).toLocaleUpperCase() + g.slice(1)).join(' ') : null;
}

/**
 * Names still missing after the Bible's own words, from its language's
 * Bibles: a speaker, a hearer, a person or place known in Hebrew or Greek
 * only gets the commonest rendering of the words that name them (their
 * lexemes are in the alignments' source index, which every edition shares,
 * so this also serves a Bible with no alignment of its own).
 */
export async function glossNames(data: ChapterAnnotations, iso: string): Promise<ChapterAnnotations> {
    const speakerMissing = (s: SpeechInfo) => !s.speakerLocal && !s.speakerName;
    const hearerMissing = (s: SpeechInfo) => !s.hearerLocal && !s.hearerNames.length && (s.hearerWords.length > 0 || !!s.hearerEntity);
    const needs = data.items.some(
        (i) => (i.speech?.role === 'quotation' && (speakerMissing(i.speech) || hearerMissing(i.speech))) || (i.kind === 'entity' && i.labelHbo)
    );
    if (!needs) return data;
    const [index, glosses] = await Promise.all([partsIndex(data.book).catch(() => null), glossesFor(iso)]);
    if (!index || !glosses) return data;
    const lexemeOf = new Map<string, { lexeme: string; content: boolean }>();
    for (const verse of Object.values(index))
        for (const [ids, lexeme, content] of verse.tokens)
            for (const id of ids.split('+')) lexemeOf.set(id, { lexeme, content: content === 1 });
    const prefix = GREEK_NT.includes(data.book) ? 'grc:' : 'hbo:';
    const gloss = (ids: string[] | undefined) => (ids?.length ? glossOf(ids, lexemeOf, glosses, prefix) : null);
    // An entity: the commonest name among its explicit mentions in the chapter.
    const entityNames = new Map<string, string | null>();
    const entity = (id: string | null | undefined): string | null => {
        if (!id) return null;
        if (!entityNames.has(id)) {
            const seen = new Map<string, number>();
            for (const w of data.mentions?.get(id) ?? []) {
                const g = gloss([w]);
                if (g) seen.set(g, (seen.get(g) ?? 0) + 1);
            }
            entityNames.set(id, seen.size ? [...seen].reduce((a, b) => (b[1] > a[1] ? b : a))[0] : null);
        }
        return entityNames.get(id) ?? null;
    };
    const items = data.items.map((item) => {
        const s = item.speech;
        if (s?.role === 'quotation') {
            // A speaker: their proper name's words (anywhere in the book),
            // their name in the chapter, the words naming them here.
            const speakerLocal = speakerMissing(s)
                ? (gloss(s.speakerNameWords) ?? entity(s.speakerEntity) ?? gloss(s.speakerWords))
                : s.speakerLocal;
            const hearerLocal = hearerMissing(s) ? (entity(s.hearerEntity) ?? gloss(s.hearerWords)) : s.hearerLocal;
            return speakerLocal === s.speakerLocal && hearerLocal === s.hearerLocal ? item : { ...item, speech: { ...s, speakerLocal, hearerLocal } };
        }
        if (item.kind === 'entity' && item.labelHbo) {
            const name = entity(item.entityId) ?? (item.mention === 'explicit' ? gloss(item.sourceIds.words) : null);
            return name ? { ...item, label: name, labelHbo: false } : item;
        }
        return item;
    });
    return { ...data, items: nameBySpeaker(items) };
}

/** A draft's own alignment (its .align, see ../bw/drafts.ts) in the shape
 *  of part-alignments: each Hebrew word its own part, linked to the
 *  draft's words; verses numbered as the Hebrew. */
export function draftParts(
    code: string,
    words: Map<number, Map<string, number[]>> | null,
    book: string,
    chapter: number
): ChapterParts | null {
    if (!words) return null;
    const verses = new Map<number, PartsVerseLinks[]>();
    for (const [verse, byId] of words) {
        const ids = [...byId.keys()];
        verses.set(verse, [
            {
                key: `${book} ${chapter}:${verse}`,
                position: 0,
                source: {
                    units: ids.map((id, i) => [id, 'stem', '', i]),
                    tokens: ids.map((id, i) => [id, '', 1, i])
                } as PartsVerseLinks['source'],
                links: new Map(ids.map((id, i) => [i, byId.get(id)!]))
            }
        ]);
    }
    return { edition: { edition: code, file: '', verseMap: '', index: '_index' }, verses };
}
