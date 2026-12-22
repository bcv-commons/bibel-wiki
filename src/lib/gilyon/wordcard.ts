/**
 * The word card: tap a word of the translation, see the Hebrew or Greek
 * word it renders, what that means, and how the Bibles of this language
 * usually translate it.
 *
 *  - which source words: the word alignment of exactly this text
 *    (../reader/partAlignments.ts), so only Bibles that have one get cards;
 *  - meanings: STEPBible's brief lexicons, read one word at a time from the
 *    Free Use Bible API through Gilyon's adapter (vendor/helloao.mjs). All
 *    of an entry's meanings: which one a verse has is not stated. The long
 *    Hebrew definitions stay off (they need Online Bible's permission);
 *  - usual translations: bcv-commons/lexeme-alignments (anchor.ts).
 */

import { partsIndex, positionsOfWords, type ChapterParts } from '../reader/partAlignments';
import { lexemeRenderings } from './anchor';
import { GREEK_NT } from './config';
import { esc } from './html';
import { unwrap, verseLayout, wordRanges, wrapRange } from './words';

export interface WordCardLabels {
    /** "Meanings" and "In Bibles of this language". */
    meanings: string;
    renderings: string;
    none: string;
    failed: string;
    loading: string;
    close: string;
    /** "Previous word", "Next word". */
    prev: string;
    next: string;
}

export interface WordEntry {
    lexeme: string;
    lemma: string;
    transliteration: string | null;
    /** Short meanings, in English. */
    glosses: string[];
    /** The commonest translations in the Bible's language, lower case. */
    renderings: string[];
}

/** Translations listed at most. */
const RENDERINGS = 5;

/**
 * The lexemes ("hbo:7225") behind one word of a verse: of the source words
 * linked to it, those that carry meaning; the others (prefixes, particles)
 * only when there is nothing else. `lexemeOf`: for an alignment that names
 * its words but not their lexemes (a draft's).
 */
export function lexemesAt(
    parts: ChapterParts,
    verse: number,
    position: number,
    greek: boolean,
    lexemeOf?: (id: string) => { lexeme: string; content: boolean } | undefined
): string[] {
    const found: Array<{ lexeme: string; content: boolean }> = [];
    for (const v of parts.verses.get(verse) ?? [])
        for (const [id, lexeme, content] of v.source.tokens) {
            if (!positionsOfWords(v, [id]).includes(position)) continue;
            const word = lexeme ? { lexeme, content: content === 1 } : lexemeOf?.(id);
            if (word) found.push(word);
        }
    const telling = found.some((w) => w.content) ? found.filter((w) => w.content) : found;
    // A word can stand for several lexemes together ("1537+4053").
    return [...new Set(telling.flatMap((w) => w.lexeme.split(/[+|]/)).filter(Boolean))].map((l) => `${greek ? 'grc' : 'hbo'}:${l}`);
}

interface Sense {
    lemma: string;
    transliteration: string | null;
    gloss: string;
}

const senses = new Map<string, Promise<Sense[] | null>>();

/** A lexeme's senses; null when the lexicon has no entry for it. A failed
 *  request is tried again the next time. */
function sensesOf(lexeme: string): Promise<Sense[] | null> {
    let p = senses.get(lexeme);
    if (!p) {
        p = (async () => {
            const { lexicon } = await import('./vendor/helloao.mjs');
            const { annotations } = await lexicon({ lexemes: [lexeme] });
            return annotations[0]?.source.senses ?? null;
        })();
        p.catch(() => senses.delete(lexeme));
        senses.set(lexeme, p);
    }
    return p;
}

/** What a card says of one lexeme; null when the lexicon doesn't have it. */
export function entryFrom(lexeme: string, found: Sense[] | null, renderings: string[] | undefined): WordEntry | null {
    if (!found?.length) return null;
    return {
        lexeme,
        lemma: found[0].lemma,
        transliteration: found[0].transliteration,
        glosses: [...new Set(found.map((s) => s.gloss))],
        renderings: (renderings ?? []).slice(0, RENDERINGS)
    };
}

/** The inside of a card. `lang`: the Bible's language, for its words. */
export function cardHtml(entries: WordEntry[], labels: WordCardLabels, lang: string): string {
    const body = entries
        .map((e) => {
            const greek = e.lexeme.startsWith('grc:');
            return `<section class="gil-card-entry"><div class="gil-card-head"><span class="gil-card-lemma" lang="${greek ? 'grc' : 'hbo'}" dir="${
                greek ? 'ltr' : 'rtl'
            }">${esc(e.lemma)}</span>${e.transliteration ? ` <em>${esc(e.transliteration)}</em>` : ''}</div><div><span class="gil-card-label">${esc(
                labels.meanings
            )}:</span> <span lang="en" dir="ltr">${e.glosses.map(esc).join(' · ')}</span></div>${
                e.renderings.length
                    ? `<div><span class="gil-card-label">${esc(labels.renderings)}:</span> <span lang="${esc(lang)}" dir="auto">${e.renderings
                          .map(esc)
                          .join(' · ')}</span></div>`
                    : ''
            }</section>`;
        })
        .join('');
    return entries.length
        ? `${body}<div class="gil-card-credit"><a href="https://www.stepbible.org" target="_blank" rel="noopener noreferrer">STEPBible.org</a> (Tyndale House, Cambridge), CC BY 4.0 · bible.helloao.org${
              entries.some((e) => e.renderings.length) ? ' · bcv-commons/lexeme-alignments' : ''
          }</div>`
        : `<div>${esc(labels.none)}</div>`;
}

/** Where in the page's text a tap fell. */
function caretAt(x: number, y: number): { node: Node; offset: number } | null {
    const d = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null };
    const p = d.caretPositionFromPoint?.(x, y);
    if (p) return { node: p.offsetNode, offset: p.offset };
    const r = document.caretRangeFromPoint?.(x, y);
    return r ? { node: r.startContainer, offset: r.startOffset } : null;
}

export function closeWordCard(root: ParentNode): void {
    root.querySelectorAll('.gil-card').forEach((el) => el.remove());
    unwrap(root, 'span.gil-card-word');
}

export interface WordCardContext {
    parts: ChapterParts;
    book: string;
    /** The Bible's language (three-letter), for its usual translations. */
    iso: string;
    labels: WordCardLabels;
    /** The verse's text the alignment was checked on. */
    verseText: (verse: number) => string | null;
    phrasesOf: (verse: number) => HTMLElement[];
}

/** The positions of a verse's words that have a card, in order. */
function cardPositions(parts: ChapterParts, verse: number): number[] {
    const at = new Set<number>();
    for (const v of parts.verses.get(verse) ?? [])
        for (const [id] of v.source.tokens) for (const p of positionsOfWords(v, [id])) at.add(p);
    return [...at].sort((a, b) => a - b);
}

/** Where a verse's words are in the page; null when the page's text is not
 *  the text the alignment was checked on. */
function rangesOf(verse: number, ctx: WordCardContext): Array<{ start: number; end: number }> | null {
    const text = ctx.verseText(verse);
    const phrases = ctx.phrasesOf(verse);
    return text && phrases.length ? wordRanges(verseLayout(phrases), text) : null;
}

/** Show which words have a card (span.gil-tap), while the cards are on. */
export function markWords(root: ParentNode, ctx: WordCardContext): void {
    unmarkWords(root);
    for (const verse of ctx.parts.verses.keys()) {
        const ranges = rangesOf(verse, ctx);
        if (!ranges) continue;
        const layout = verseLayout(ctx.phrasesOf(verse));
        // From the last word back: wrapping one leaves what is before it in place.
        for (const p of cardPositions(ctx.parts, verse).reverse()) {
            if (!ranges[p]) continue;
            wrapRange(layout, ranges[p].start, ranges[p].end, () => {
                const el = document.createElement('span');
                el.className = 'gil-tap';
                el.dataset.at = `${verse}:${p}`;
                return el;
            });
        }
    }
}

export function unmarkWords(root: ParentNode): void {
    unwrap(root, 'span.gil-tap');
}

/**
 * A tap on the text: open the card of the word there, or close it when that
 * is the word it is open for. False when the tap was not on a word with a
 * card (the reader then does what it does without one).
 */
export function openWordCard(
    root: HTMLElement,
    phrase: HTMLElement,
    x: number,
    y: number,
    ctx: WordCardContext,
    target?: Element | null
): boolean {
    // The tapped word's own mark says which word it is. (Asking the browser
    // where in the text a point falls is not dependable on phones.)
    const marked = target?.closest<HTMLElement>('.gil-tap[data-at]');
    if (marked && root.contains(marked)) {
        const [v, p] = marked.dataset.at!.split(':').map(Number);
        if (root.querySelector<HTMLElement>('.gil-card')?.dataset.word === `${v}:${p}`) closeWordCard(root);
        else showCard(root, v, p, ctx);
        return true;
    }
    const verse = Number.parseInt(phrase.dataset.verse ?? '', 10);
    const text = ctx.verseText(verse);
    const caret = caretAt(x, y);
    if (!text || !caret) return false;
    const layout = verseLayout(ctx.phrasesOf(verse));
    const node = layout.nodes.indexOf(caret.node as Text);
    const ranges = node < 0 ? null : wordRanges(layout, text);
    if (!ranges) return false;
    const at = layout.starts[node] + caret.offset;
    const position = ranges.findIndex((r) => at >= r.start && at <= r.end);
    if (position < 0 || !cardPositions(ctx.parts, verse).includes(position)) return false;
    if (root.querySelector<HTMLElement>('.gil-card')?.dataset.word === `${verse}:${position}`) closeWordCard(root);
    else showCard(root, verse, position, ctx);
    return true;
}

/** From the open card to the card of the word before (-1) or after (1) it,
 *  on into the next verse that has one. */
export function stepWordCard(root: HTMLElement, dir: 1 | -1, ctx: WordCardContext): void {
    const [verse, position] = (root.querySelector<HTMLElement>('.gil-card')?.dataset.word ?? '').split(':').map(Number);
    if (!Number.isFinite(position)) return;
    const here = cardPositions(ctx.parts, verse);
    const next = here[here.indexOf(position) + dir];
    if (next != null) return void showCard(root, verse, next, ctx);
    const verses = [...ctx.parts.verses.keys()].sort((a, b) => a - b);
    for (let i = verses.indexOf(verse) + dir; i >= 0 && i < verses.length; i += dir) {
        const there = cardPositions(ctx.parts, verses[i]);
        const p = dir > 0 ? there[0] : there[there.length - 1];
        if (p != null && showCard(root, verses[i], p, ctx)) return;
    }
}

/** What the cards say of some lexemes ("hbo:7225"), in a Bible's language. */
export async function wordEntries(lexemes: string[], iso: string): Promise<WordEntry[]> {
    const [found, usual] = await Promise.all([Promise.all(lexemes.map(sensesOf)), lexemeRenderings(iso)]);
    return lexemes.map((l, i) => entryFrom(l, found[i], usual?.get(l))).filter((e): e is WordEntry => !!e);
}

/** Open the card of a verse's word; false when the word is not in the page. */
function showCard(root: HTMLElement, verse: number, position: number, ctx: WordCardContext): boolean {
    // (Taking the old card's word mark out changes the text nodes.)
    closeWordCard(root);
    const range = rangesOf(verse, ctx)?.[position];
    if (!range) return false;
    wrapRange(verseLayout(ctx.phrasesOf(verse)), range.start, range.end, () => {
        const el = document.createElement('span');
        el.className = 'gil-card-word';
        return el;
    });
    const phrase = root.querySelector<HTMLElement>('.gil-card-word')?.closest<HTMLElement>('.seltxt');
    if (!phrase) return false;
    const card = document.createElement('div');
    card.className = 'gil-panel gil-card';
    card.dataset.word = `${verse}:${position}`;
    card.setAttribute('role', 'status');
    const rtl = getComputedStyle(phrase).direction === 'rtl';
    const step = (dir: 'prev' | 'next', label: string, glyph: string) =>
        `<button type="button" class="gil-card-step gil-card-${dir}" aria-label="${esc(label)}" title="${esc(label)}">${glyph}</button>`;
    const buttons = `<span class="gil-card-buttons">${step('prev', ctx.labels.prev, rtl ? '›' : '‹')}${step(
        'next',
        ctx.labels.next,
        rtl ? '‹' : '›'
    )}<button type="button" class="gil-card-close" aria-label="${esc(ctx.labels.close)}">×</button></span>`;
    card.innerHTML = `${buttons}<div class="gil-card-body"><div>${esc(ctx.labels.loading)}</div></div>`;
    phrase.after(card);
    // The card is at the foot of the screen; its word stays in sight above
    // it (the word's scroll margins, in gilyon.css, keep it clear of the card).
    root.querySelector('.gil-card-word')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });

    const greek = GREEK_NT.includes(ctx.book);
    void (async () => {
        let html: string;
        try {
            html = cardHtml(await wordEntries(await lexemesFor(ctx.parts, verse, position, ctx.book, greek), ctx.iso), ctx.labels, ctx.iso);
        } catch (e) {
            console.warn('[gilyon] word card: not read', e);
            html = `<div>${esc(ctx.labels.failed)}</div>`;
        }
        // (The buttons stay as they are: one of them may have the focus.)
        const body = card.querySelector('.gil-card-body');
        if (card.isConnected && body) body.innerHTML = html;
    })();
    return true;
}

/** A draft's alignment gives word ids only: their lexemes are in the
 *  book's source index. */
async function lexemesFor(parts: ChapterParts, verse: number, position: number, book: string, greek: boolean): Promise<string[]> {
    const named = (parts.verses.get(verse) ?? []).every((v) => v.source.tokens.every((t) => t[1]));
    if (named) return lexemesAt(parts, verse, position, greek);
    const index = await partsIndex(book);
    if (!index) throw new Error(`no source index for ${book}`);
    const of = new Map<string, { lexeme: string; content: boolean }>();
    for (const v of parts.verses.get(verse) ?? [])
        for (const [ids, lexeme, content] of index[v.key]?.tokens ?? [])
            for (const id of ids.split('+')) of.set(id, { lexeme, content: content === 1 });
    return lexemesAt(parts, verse, position, greek, (id) => of.get(id));
}
