/**
 * Finding a verse's words in the rendered page, by the positions the
 * alignments count (tokenizer v3, vendored from bcv-commons/bibles), and
 * marking them (span.gil-w).
 *
 * The page's text of a verse is checked word for word against the verse
 * text the alignment was verified on; a verse where they differ (markup that
 * splits or adds words) gets no word marks, and its annotations stay at the
 * verse.
 */

import { tokenize } from '../sofria/vendor/verse-text/tokenize.js';

/** Elements inside a verse that are not its text. */
const NOT_TEXT = '.v, .vsp, .c, .c-drop, [hidden], .meta-content, .footnote-caller, .gil-mark, .gil-inline, .caller';

interface Segment {
    node: Text;
    start: number;
    end: number;
}

/** A verse's text in the page: its text nodes, where each starts in
 *  `text` (the phrases' text, a space between phrases). */
export interface VerseLayout {
    nodes: Text[];
    starts: number[];
    text: string;
}

export function verseLayout(phrases: HTMLElement[]): VerseLayout {
    const nodes: Text[] = [];
    const firstOfPhrase = new Set<Text>();
    for (const phrase of phrases) {
        const before = nodes.length;
        const walker = document.createTreeWalker(phrase, NodeFilter.SHOW_TEXT, {
            acceptNode: (n) =>
                (n.parentElement?.closest(NOT_TEXT) && phrase.contains(n.parentElement.closest(NOT_TEXT)))
                    ? NodeFilter.FILTER_REJECT
                    : NodeFilter.FILTER_ACCEPT
        });
        for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
        if (nodes.length > before) firstOfPhrase.add(nodes[before]);
    }
    // One string over all the nodes, with where each node starts.
    let text = '';
    const starts: number[] = [];
    for (const n of nodes) {
        // Phrases (poetry lines) are kept apart, so their words don't run
        // together; within a phrase, markup may split a word.
        if (firstOfPhrase.has(n) && text) text += ' ';
        starts.push(text.length);
        text += n.data;
    }
    return { nodes, starts, text };
}

/** Where each word of the verse is in `layout.text`, by the alignments'
 *  tokenizer. Null when the words don't match `verseText` word for word. */
export function wordRanges(layout: VerseLayout, verseText: string): Array<{ start: number; end: number }> | null {
    const { text } = layout;
    if (text !== text.normalize('NFC')) return null;
    const words: Array<{ start: number; end: number; token: string }> = [];
    for (const m of text.matchAll(/[\p{L}\p{M}]+/gu)) {
        const run = m[0];
        const toks = tokenize(run) as string[];
        if (!toks.length) continue;
        if (toks.length === 1) {
            words.push({ start: m.index!, end: m.index! + run.length, token: toks[0] });
        } else if (toks.join('') === run) {
            let at = m.index!;
            for (const t of toks) {
                words.push({ start: at, end: at + t.length, token: t });
                at += t.length;
            }
        } else {
            return null;
        }
    }
    const expected = tokenize(verseText) as string[];
    if (expected.length !== words.length || expected.some((t, i) => t !== words[i].token)) return null;
    return words.map(({ start, end }) => ({ start, end }));
}

/** Wrap the verse's text from `from` to `to` (offsets in `layout.text`) in
 *  elements made by `make`, one per text node it touches. */
export function wrapRange(layout: VerseLayout, from: number, to: number, make: () => HTMLElement): void {
    layout.nodes.forEach((node, i) => {
        const a = layout.starts[i];
        const b = a + node.data.length;
        if (b <= from || a >= to) return;
        const start = Math.max(from, a) - a;
        const end = Math.min(to, b) - a;
        if (!node.data.slice(start, end).trim()) return;
        if (end < node.data.length) node.splitText(end);
        const middle = start > 0 ? node.splitText(start) : node;
        const el = make();
        middle.parentNode!.insertBefore(el, middle);
        el.appendChild(middle);
    });
}

/** Take out the elements matching `selector`, leaving their text. */
export function unwrap(root: ParentNode, selector: string): void {
    const parents = new Set<Node>();
    root.querySelectorAll(selector).forEach((el) => {
        const parent = el.parentNode;
        if (!parent) return;
        while (el.firstChild) parent.insertBefore(el.firstChild, el);
        parent.removeChild(el);
        parents.add(parent);
    });
    parents.forEach((p) => p.normalize());
}

/** The words of one verse in the page: per position, its pieces of text
 *  (a word split by markup has several). Null when they don't match
 *  `verseText` word for word. */
export function verseWords(phrases: HTMLElement[], verseText: string): Segment[][] | null {
    const layout = verseLayout(phrases);
    const ranges = wordRanges(layout, verseText);
    if (!ranges) return null;
    const { nodes, starts } = layout;
    const words = ranges;
    // Text offsets → pieces of nodes.
    return words.map(({ start, end }) => {
        const segs: Segment[] = [];
        for (let i = 0; i < nodes.length; i++) {
            const a = starts[i];
            const b = a + nodes[i].data.length;
            if (b <= start || a >= end) continue;
            segs.push({ node: nodes[i], start: Math.max(start, a) - a, end: Math.min(end, b) - a });
        }
        return segs;
    });
}

/** The text of some positions, gaps shown as "…". */
export function wordsText(words: Segment[][], positions: number[]): string {
    const out: string[] = [];
    let prev = -2;
    for (const p of positions) {
        const w = words[p];
        if (!w) continue;
        if (prev >= 0 && p !== prev + 1) out.push('…');
        out.push(w.map((s) => s.node.data.slice(s.start, s.end)).join(''));
        prev = p;
    }
    return out.join(' ');
}

/** Wrap words in span.gil-w, each listing the items on it (data-gil-items).
 *  `marks`: position → item ids. */
export function markWords(words: Segment[][], marks: Map<number, string[]>): void {
    // Per text node, its pieces from the end backwards, so splitting a node
    // leaves the offsets still to do as they were.
    const perNode = new Map<Text, Array<Segment & { ids: string[] }>>();
    for (const [p, ids] of marks) {
        for (const seg of words[p] ?? []) {
            const list = perNode.get(seg.node) ?? [];
            list.push({ ...seg, ids });
            perNode.set(seg.node, list);
        }
    }
    for (const [node, segs] of perNode) {
        segs.sort((a, b) => b.start - a.start);
        for (const seg of segs) {
            if (seg.end < node.data.length) node.splitText(seg.end);
            const middle = seg.start > 0 ? node.splitText(seg.start) : node;
            const span = document.createElement('span');
            span.className = 'gil-w';
            span.dataset.gilItems = seg.ids.join(' ');
            middle.parentNode!.insertBefore(span, middle);
            span.appendChild(middle);
        }
    }
}

/** Take the word marks out again, leaving the text as it was. */
export function unmarkWords(root: ParentNode): void {
    unwrap(root, 'span.gil-w');
}
