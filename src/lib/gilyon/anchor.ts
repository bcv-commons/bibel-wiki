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
import { draftFor, fetchDraftWordLinks, isPublishedChapter } from '../bw/drafts';
import type { GilyonItem, SpeechInfo, SpeechSpan } from './model';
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
    chapter: number,
    texts: Map<number, string>
): string | null {
    const byVerse = new Map<number, Set<number>>();
    for (const w of wordIds) {
        const v = verseOfId(w, chapter);
        const at = v == null ? undefined : byKey.get(`${book} ${chapter}:${v}`);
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
    const speakerLocal = localName(
        { entity: s.speakerEntity, named: s.speakerNamed, words: s.speakerWords, labels: s.speakerLabels },
        render,
        data.mentions,
        data.lang
    );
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
 *  texts the alignment was checked on, by verse, for names in its words. */
export function placeItems(data: ChapterAnnotations, parts: ChapterParts, texts?: Map<number, string>): ChapterAnnotations {
    // Hebrew/Greek verse key → the edition's verse and its links.
    const byKey = new Map<string, { verse: number; links: PartsVerseLinks }>();
    for (const [verse, list] of parts.verses) for (const links of list) byKey.set(links.key, { verse, links });
    // A person or place known by a Hebrew name only: the Bible's own word
    // for it, the most frequent of the chapter's explicit mentions (else
    // of this word, when it is one).
    const entityNames = new Map<string, string | null>();
    const localEntity = (item: GilyonItem): GilyonItem => {
        if (item.kind !== 'entity' || !item.labelHbo || !item.entityId || !texts) return item;
        if (!entityNames.has(item.entityId)) {
            const seen = new Map<string, number>();
            for (const w of data.mentions?.get(item.entityId) ?? []) {
                const r = renderedWords([w], byKey, data.book, data.chapter, texts);
                if (r) seen.set(r, (seen.get(r) ?? 0) + 1);
            }
            entityNames.set(item.entityId, seen.size ? [...seen].reduce((a, b) => (b[1] > a[1] ? b : a))[0] : null);
        }
        const name = entityNames.get(item.entityId);
        return name ? { ...item, label: name, labelHbo: false } : item;
    };
    const items = data.items.map((item) => {
        if (parts.edition.index !== '_index') return item;
        // A speech is tinted, not marked word by word; its speaker and hearer
        // are named in the Bible's own words where it can be done.
        if (item.speech?.role === 'quotation') {
            const spans = speechSpans(item, byKey, data.book, data.chapter);
            const render = (ids: string[]) => (texts ? renderedWords(ids, byKey, data.book, data.chapter, texts) : null);
            const speech = localNames(item.speech, render, data);
            return spans.length ? { ...item, speech, speechSpans: spans } : { ...item, speech };
        }
        const named = localEntity(item);
        const placed = placeItem(named, byKey, data.book);
        if (!placed) return named;
        // The verse follows the edition's numbering even when no word does.
        return { ...named, placed, verse: placed.verse };
    });
    return { ...data, items: nameBySpeaker(items), aligned: parts.edition.edition };
}

/** One name per speaker in a chapter. A speech whose speaker the Bible's
 *  words don't name here gets the name they have in the chapter's other
 *  speeches (the same speaker id): the most frequent, the first on a tie.
 *  A speaker not marked as a named person is called that in all of them:
 *  the words naming them at each speech vary ("the woman", "she"). */
export function nameBySpeaker(input: GilyonItem[]): GilyonItem[] {
    // Words that name two speakers in the chapter (the source at odds with
    // itself: "the voice of the Lord" for the Lord, and once for Isaiah)
    // name the one they name most often; the other is not called by them.
    const wordsKey = (s: SpeechInfo) => [...s.speakerWords].sort().join(' ');
    const users = new Map<string, Map<string, number>>();
    for (const i of input) {
        const s = i.speech;
        if (!s?.speakerId || s.speakerNamed || !s.speakerWords.length) continue;
        const ids = users.get(wordsKey(s)) ?? new Map<string, number>();
        ids.set(s.speakerId, (ids.get(s.speakerId) ?? 0) + 1);
        users.set(wordsKey(s), ids);
    }
    const items = input.map((i) => {
        const s = i.speech;
        const ids = s?.speakerId && !s.speakerNamed && s.speakerLocal ? users.get(wordsKey(s)) : undefined;
        if (!s || !ids || ids.size < 2) return i;
        const owner = [...ids].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
        return owner === s.speakerId ? i : { ...i, speech: { ...s, speakerLocal: null } };
    });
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

/** Place a chapter's annotations on the words of the text on screen.
 *  `verses` is that text (chapterVerses), `hint` its source edition id. */
export async function anchorAnnotations(
    data: ChapterAnnotations,
    iso: string,
    verses: ChapterVerse[],
    hint: string | null
): Promise<ChapterAnnotations> {
    if (!data.items.some((i) => i.verse != null)) return data;
    // A draft's own alignment, except for a chapter of the published text
    // joined with it: that is found among its language's editions.
    const draft = draftFor(iso);
    const published = !!draft && isPublishedChapter(draft, data.book, data.chapter);
    const parts =
        draft && !published
            ? await draftParts(draft.code, await fetchDraftWordLinks(draft, data.book, data.chapter, verses).catch(() => null), data.book, data.chapter)
            : await getChapterParts(published ? draft!.language : iso, data.book, data.chapter, verses, hint).catch(() => null);
    if (!parts) return data;
    // The verse texts (a verse set as poetry is in parts: joined).
    const texts = new Map<number, string>();
    for (const v of verses) if (v.num != null) texts.set(v.num, texts.has(v.num) ? `${texts.get(v.num)} ${v.text}` : v.text);
    return placeItems(data, parts, texts);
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
