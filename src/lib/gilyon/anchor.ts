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
 *  - Words and Range: the words the source words are linked to;
 *  - Point (between two words): after the words its `after` word is linked
 *    to, only for anchoring tiers high and medium;
 *  - Passage, or a word no alignment link reaches: the verse.
 *
 * The verse itself also follows the edition's verse map: Gilyon's verse
 * numbers are the Hebrew/Greek text's, which the translation can number
 * differently.
 */

import type { ChapterVerse } from '../sofria';
import { getChapterParts, positionsOfWords, type ChapterParts, type PartsVerseLinks } from '../reader/partAlignments';
import type { ChapterAnnotations } from './load';
import { draftFor, fetchDraftWordLinks } from '../bw/drafts';
import type { GilyonItem, SpeechSpan } from './model';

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
    else if (ids.after && item.anchoring.tier !== 'low') {
        const place = pointPlace(at.links, ids.after, ids.before);
        if (place != null) {
            positions = [place];
            point = true;
        }
    }
    return { verse: at.verse, positions, point };
}

/** Verse of a source word id ("o060010020011" → 2), when in `chapter`. */
function verseOfId(id: string, chapter: number): number | null {
    const s = strip(id);
    return Number(s.slice(2, 5)) === chapter ? Number(s.slice(5, 8)) : null;
}

/**
 * A speech's words in the translation, verse by verse: in its first verse
 * from the first word its own first word or any after it is linked to, in
 * its last up to the last word linked to its last word or any before it,
 * the verses between whole. A verse the alignment has no key for is left out
 * (the page then finds the speech's edges itself, dom.ts).
 */
export function speechSpans(
    item: GilyonItem,
    byKey: Map<string, { verse: number; links: PartsVerseLinks }>,
    book: string,
    chapter: number
): SpeechSpan[] {
    const { first, last } = item.sourceIds;
    if (!first || !last) return [];
    const a = strip(first);
    const b = strip(last);
    const from = verseOfId(first, chapter) ?? (a.slice(2, 5) < String(chapter).padStart(3, '0') ? 1 : null);
    const to = verseOfId(last, chapter) ?? (b.slice(2, 5) > String(chapter).padStart(3, '0') ? 999 : null);
    if (from == null || to == null) return [];
    const out: SpeechSpan[] = [];
    for (let v = from; v <= to; v++) {
        const at = byKey.get(`${book} ${chapter}:${v}`);
        if (!at) {
            if (v > from && v < to) continue;
            if (to === 999) break;
            continue;
        }
        const ids = at.links.source.tokens.map((t) => t[0]).filter((id) => id >= a.slice(0, id.length) && id <= b.slice(0, id.length));
        const pos = positionsOfWords(at.links, ids);
        const isFirst = v === verseOfId(first, chapter);
        const isLast = v === verseOfId(last, chapter);
        if (!pos.length && (isFirst || isLast)) continue;
        out.push({ verse: at.verse, from: isFirst ? pos[0] : null, to: isLast ? pos[pos.length - 1] : null });
    }
    return out;
}

/** The chapter's items with their places in the translation, where an
 *  alignment gives them. The input is left as it was. */
export function placeItems(data: ChapterAnnotations, parts: ChapterParts): ChapterAnnotations {
    // Hebrew/Greek verse key → the edition's verse and its links.
    const byKey = new Map<string, { verse: number; links: PartsVerseLinks }>();
    for (const [verse, list] of parts.verses) for (const links of list) byKey.set(links.key, { verse, links });
    const items = data.items.map((item) => {
        if (parts.edition.index !== '_index') return item;
        // A speech is tinted, not marked word by word.
        if (item.speech?.role === 'quotation') {
            const spans = speechSpans(item, byKey, data.book, data.chapter);
            return spans.length ? { ...item, speechSpans: spans } : item;
        }
        const placed = placeItem(item, byKey, data.book);
        if (!placed) return item;
        // The verse follows the edition's numbering even when no word does.
        return { ...item, placed, verse: placed.verse };
    });
    return { ...data, items, aligned: parts.edition.edition };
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
    const draft = draftFor(iso);
    const parts = draft
        ? await draftParts(draft.code, await fetchDraftWordLinks(draft, data.book, data.chapter, verses).catch(() => null), data.book, data.chapter)
        : await getChapterParts(iso, data.book, data.chapter, verses, hint).catch(() => null);
    return parts ? placeItems(data, parts) : data;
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
