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
import {
    getChapterParts,
    partsIndex,
    positionsOfWords,
    type ChapterParts,
    type PartsVerseLinks
} from '../reader/partAlignments';
import type { ChapterAnnotations } from './load';
import type { GilyonItem } from './model';

const strip = (id: string) => id.replace(/^[a-z]/, '');

/** An item's key, the same wherever it is placed. */
export const itemKey = (item: GilyonItem) => `${item.collection}/${item.id}`;

/** Indexes (in the verse's source tokens) of an item's own source words. */
function sourceTokens(item: GilyonItem, tokens: string[]): number[] {
    const at = (id: string | undefined) => (id ? tokens.indexOf(strip(id)) : -1);
    const ids = item.sourceIds;
    if (ids.words?.length) return ids.words.map(at).filter((i) => i >= 0);
    if (ids.first && ids.last) {
        const a = at(ids.first);
        const b = at(ids.last);
        return a >= 0 && b >= a ? Array.from({ length: b - a + 1 }, (_, k) => a + k) : [];
    }
    if (ids.after && item.anchoring.tier !== 'low') {
        const a = at(ids.after);
        return a >= 0 ? [a] : [];
    }
    return [];
}

/**
 * Each item's words in the Hebrew/Greek text itself, as "verse:ordinal"
 * (the content-word ordinals of part-alignments' index, which the parallel
 * view's original panel knows its words by: wordAlignment.ts's
 * buildWordOrdinalMap). Function words are not in that map and are left out.
 * Items as loaded (their verse in the source's numbering).
 */
export async function originalWordKeys(data: ChapterAnnotations): Promise<Map<string, Set<string>>> {
    const out = new Map<string, Set<string>>();
    const index = await partsIndex(data.book).catch(() => null);
    if (!index) return out;
    for (const item of data.items) {
        if (item.verse == null || item.chapter !== data.chapter) continue;
        const v = index[`${data.book} ${item.chapter}:${item.verse}`];
        if (!v) continue;
        const keys = new Set<string>();
        for (const t of sourceTokens(item, v.tokens.map((t) => t[0]))) {
            if (v.tokens[t][2] !== 1) continue;
            const ordinal = v.tokens.slice(0, t).filter((x) => x[2] === 1).length;
            keys.add(`${item.verse}:${ordinal}`);
        }
        if (keys.size) out.set(itemKey(item), keys);
    }
    return out;
}

/** Positions of every source word from `first` to `last` (one verse). */
function rangePositions(v: PartsVerseLinks, first: string, last: string): number[] {
    const ids = v.source.tokens.map((t) => t[0]);
    const a = ids.indexOf(strip(first));
    const b = ids.indexOf(strip(last));
    if (a < 0 || b < a) return [];
    return positionsOfWords(v, ids.slice(a, b + 1));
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
        const after = positionsOfWords(at.links, [ids.after]);
        if (after.length) {
            positions = [after[after.length - 1]];
            point = true;
        }
    }
    return { verse: at.verse, positions, point };
}

/** The chapter's items with their places in the translation, where an
 *  alignment gives them. The input is left as it was. */
export function placeItems(data: ChapterAnnotations, parts: ChapterParts): ChapterAnnotations {
    // Hebrew/Greek verse key → the edition's verse and its links.
    const byKey = new Map<string, { verse: number; links: PartsVerseLinks }>();
    for (const [verse, list] of parts.verses) for (const links of list) byKey.set(links.key, { verse, links });
    const items = data.items.map((item) => {
        if (parts.edition.index !== '_index') return item;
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
    const parts = await getChapterParts(iso, data.book, data.chapter, verses, hint).catch(() => null);
    return parts ? placeItems(data, parts) : data;
}
