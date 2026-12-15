/**
 * Placing Gilyon items in the rendered chapter (the reader's #content).
 *
 *  - a note its collection wants in the text itself (`inline`) is written
 *    there, in brackets: after the word it follows where an alignment places
 *    it, else at the end of its verse; a long one is a block of its own
 *    after the verse (the expanded text of Svenska Kärnbibeln);
 *  - a verse with other items gets a small marker at its end; tapping it
 *    opens a panel with the items under the paragraph, and tapping again
 *    closes it;
 *  - items about the chapter as a whole (and any whose verse isn't on the
 *    page) go in a "Notes on this chapter" block above the text, so nothing
 *    is ever left out unseen;
 *  - the collections used are credited at the end of the chapter.
 *
 * Runs again whenever the chapter is rendered again or the visitor's choices
 * change; `clearGilyon` takes everything out first.
 */

import { GILYON_KINDS } from './config';
import { esc } from './html';
import type { ChapterAnnotations, CollectionInfo } from './load';
import type { GilyonItem } from './model';
import { parseRef, refLabel } from './refs';
import { markWords, unmarkWords, verseWords, wordsText } from './words';
import { clearSpeeches, decorateSpeeches, focusSpeaker, showSpeechTip } from './speech';

export interface GilyonLabels {
    chapterNotes: string;
    verseNotes: string;
    sources: string;
    speaker: string;
    names: string;
    machine: string;
    /** "Who speaks" (the row of speakers), and a speaker with no name. */
    speakers: string;
    someone: string;
}

export interface GilyonContext {
    /** Two-letter interface language, for collection titles (after the
     *  Bible's own language). */
    lang: string;
    labels: GilyonLabels;
    /** The book's name in the Bible shown, or null when it doesn't have it
     *  (the reference is then plain text, not a link). */
    bookName: (code: string) => string | null;
    /** Open a chapter, highlighting verses. */
    openRef: (book: string, chapter: number, verses: number[]) => void;
    /** The text of one verse of the Bible on screen (the text the alignment
     *  was checked against), for finding its words in the page. */
    verseText?: (verse: number) => string | null;
    /** Does a phrase label ("2-3") include this verse. */
    verseIncludes: (label: string, verse: number) => boolean;
}

const PARTS = '.gil-mark, .gil-panel, .gil-chapter, .gil-sources, .gil-inline, .gil-speakers, .gil-sp-tip';
/** An inline note longer than this (characters of its wording) is a block
 *  after its verse, not part of the sentence. */
const INLINE_BLOCK_FROM = 220;

/** Items behind each marker, by its key. */
let byMarker = new Map<string, GilyonItem[]>();
let current: { data: ChapterAnnotations; ctx: GilyonContext } | null = null;
/** Each item's id (data-gil-item / data-gil-items), and the words of the
 *  translation it is on. */
let itemIds = new Map<GilyonItem, string>();
let itemWords = new Map<GilyonItem, string>();

export function clearGilyon(root: ParentNode): void {
    root.querySelectorAll(PARTS).forEach((el) => el.remove());
    unmarkWords(root);
    if (root instanceof HTMLElement) clearSpeeches(root);
    byMarker = new Map();
    itemIds = new Map();
    itemWords = new Map();
    current = null;
}

/** Mark the words each placed item is on, verse by verse. A verse whose
 *  page text doesn't match the aligned text word for word gets none. */
function placeWords(root: HTMLElement, data: ChapterAnnotations, ctx: GilyonContext): void {
    if (!ctx.verseText) return;
    const byVerse = new Map<number, GilyonItem[]>();
    for (const item of data.items) {
        if (!item.placed?.positions.length || item.chapter !== data.chapter) continue;
        const list = byVerse.get(item.placed.verse) ?? [];
        list.push(item);
        byVerse.set(item.placed.verse, list);
    }
    for (const [verse, items] of byVerse) {
        const text = ctx.verseText(verse);
        const phrases = [...root.querySelectorAll<HTMLElement>(`.seltxt[data-verse="${verse}"]`)];
        const words = text && phrases.length ? verseWords(phrases, text) : null;
        if (!words) continue;
        const marks = new Map<number, string[]>();
        for (const item of items) {
            const positions = item.placed!.positions.filter((p) => p < words.length);
            if (!positions.length) continue;
            itemWords.set(item, wordsText(words, positions));
            for (const p of positions) {
                const ids = marks.get(p) ?? [];
                ids.push(itemIds.get(item)!);
                marks.set(p, ids);
            }
        }
        markWords(words, marks);
    }
}

/** What the HTML of the items needs beside the items: the chapter's data,
 *  the context, each item's id in the page and the translation words it is
 *  on. The reader keeps these in this module; the parallel view passes its
 *  own (ParallelView.svelte). */
export interface GilyonView {
    data: ChapterAnnotations;
    ctx: GilyonContext;
    id: (item: GilyonItem) => string;
    words: (item: GilyonItem) => string | undefined;
}

function readerView(): GilyonView | null {
    return current
        ? { ...current, id: (i) => itemIds.get(i) ?? '', words: (i) => itemWords.get(i) }
        : null;
}

/** A collection's title in the Bible's language, else the interface's. */
function title(c: CollectionInfo | undefined, view: GilyonView): string {
    if (!c) return '';
    const t = c.title;
    return (view.data.lang && t[view.data.lang]) || t[view.ctx.lang] || t.en || Object.values(t)[0] || c.key;
}

function refHtml(ref: string, ctx: GilyonContext): string {
    const r = parseRef(ref);
    if (!r) return esc(ref);
    const name = ctx.bookName(r.book);
    const text = esc(`${name ?? r.book} ${refLabel(ref)}`.trim());
    if (!name || r.chapter == null) return `<span class="gil-xref">${text}</span>`;
    return `<a class="gil-ref gil-xref" href="#" data-gil-ref="${esc(ref)}">${text}</a>`;
}

const KIND_ORDER = new Map(GILYON_KINDS.map((k, i) => [k, i]));

function itemHtml(item: GilyonItem, view: GilyonView, at: string | null): string {
    const ctx = view.ctx;
    const parts: string[] = [];
    if (at) parts.push(`<span class="gil-at">${esc(at)}</span>`);
    const onWords = view.words(item);
    if (onWords && item.kind !== 'speech') {
        parts.push(`<span class="gil-tw">${item.placed?.point ? '↳ ' : ''}${esc(onWords)}</span>`);
    }
    if (item.speech) {
        const s = item.speech;
        const who = s.speakerLocal ?? s.speakerName ?? s.speakerHbo ?? ctx.labels.someone;
        const to = s.hearerLocal ?? [...new Set(s.hearerNames)].join(', ');
        parts.push(`<span class="gil-label">${esc(ctx.labels.speaker)}: ${esc(who)}${to ? ` → ${esc(to)}` : ''}</span>`);
    } else if (item.kind === 'speech') {
        parts.push(`<span class="gil-label">${esc(ctx.labels.speaker)}: ${esc(item.label ?? '')}</span>`);
    } else if (item.words.length && (item.kind === 'note' || item.kind === 'translation' || item.kind === 'crossref')) {
        parts.push(
            `<span class="gil-words" lang="${esc(item.wordsLang ?? '')}" dir="rtl">${esc(item.words.join(' '))}</span>`
        );
    }
    if (item.html) parts.push(`<div class="gil-body">${item.html}</div>`);
    if (item.machine) parts.push(`<span class="gil-machine">${esc(ctx.labels.machine)}</span>`);
    if (item.refs.length) parts.push(`<div class="gil-refs">${item.refs.map((r) => refHtml(r, ctx)).join('')}</div>`);
    return `<div class="gil-item gil-kind-${item.kind}" data-gil-item="${esc(view.id(item))}" data-anchoring="${esc(item.anchoring.status)}${
        item.anchoring.tier ? `-${esc(item.anchoring.tier)}` : ''
    }">${parts.join(' ')}</div>`;
}

/** Items grouped by collection (catalogue order), kinds in a fixed order.
 *  People and places are one line of names per collection, each name once. */
export function groupsHtml(items: GilyonItem[], view: GilyonView, withAt: boolean): string {
    const ctx = view.ctx;
    const out: string[] = [];
    const listed = new Set<string>();
    for (const [key, c] of view.data.shown) {
        const mine = items
            .filter((i) => i.collection === key)
            .sort((a, b) => (KIND_ORDER.get(a.kind)! - KIND_ORDER.get(b.kind)!) || (a.verse ?? 0) - (b.verse ?? 0));
        if (!mine.length) continue;
        // (A name known in Hebrew only is not listed.)
        const entities = mine.filter((i) => i.kind === 'entity' && i.label && !i.labelHbo);
        // A name an earlier collection listed already is not listed again
        // (entity mentions holds ACAI's own word links as well).
        const fresh = [...new Set(entities.map((i) => i.label!))].filter((name) => !listed.has(name.toLowerCase()));
        for (const name of fresh) listed.add(name.toLowerCase());
        const names = fresh.map((name) => {
            const ids = entities.filter((i) => i.label === name).map((i) => esc(view.id(i))).join(' ');
            return `<span class="gil-name" data-gil-item="${ids}">${esc(name)}</span>`;
        });
        const rest = mine.filter((i) => i.kind !== 'entity');
        const body = rest
            .map((i) => {
                const at = withAt
                    ? i.verse != null
                        ? refLabel(i.ref)
                        : null
                    : i.verseSpan;
                return itemHtml(i, view, at);
            })
            .join('');
        const namesHtml = names.length
            ? `<div class="gil-item gil-kind-entity"><span class="gil-label">${esc(ctx.labels.names)}:</span> ${names.join(' · ')}</div>`
            : '';
        if (!body && !namesHtml) continue;
        out.push(
            `<section class="gil-group" data-gil-collection="${esc(key)}"><div class="gil-group-title">${esc(
                title(c, view)
            )}</div>${body}${namesHtml}</section>`
        );
    }
    return out.join('');
}

function blockOf(el: Element, root: Element): Element {
    let node: Element = el;
    while (node.parentElement && node.parentElement !== root) node = node.parentElement;
    return node;
}

/** A note's wording as part of a line: its paragraphs run together. */
function inlineHtml(html: string): string {
    return html
        .replace(/<\/p>\s*<p>/g, ' ')
        .replace(/<\/?(p|ul)>/g, '')
        .replace(/<li>/g, ' · ')
        .replace(/<\/li>/g, '');
}

function inlineNote(item: GilyonItem, block: boolean): HTMLElement {
    const el = document.createElement('span');
    el.className = block ? 'gil-inline gil-inline-block' : 'gil-inline';
    el.dataset.gilItem = itemIds.get(item) ?? '';
    el.dataset.anchoring = `${item.anchoring.status}${item.anchoring.tier ? `-${item.anchoring.tier}` : ''}`;
    el.innerHTML = `${block ? '' : ' '}[${inlineHtml(item.html)}]`;
    return el;
}

/** Write the inline notes into the text. `phraseOf` gives a verse's last
 *  phrase. Returns the items it placed. */
function placeInline(
    root: HTMLElement,
    items: GilyonItem[],
    phraseOf: (verse: number) => HTMLElement | undefined
): Set<GilyonItem> {
    const done = new Set<GilyonItem>();
    /** The last note written after a word or a verse: the next one follows it. */
    const last = new Map<Element, Element>();
    const after = (anchor: Element, el: HTMLElement) => {
        (last.get(anchor) ?? anchor).after(el);
        last.set(anchor, el);
    };
    for (const item of items) {
        const phrase = phraseOf(item.verse!);
        if (!phrase) continue;
        const block = item.html.replace(/<[^>]*>/g, '').length >= INLINE_BLOCK_FROM;
        const word = block || !item.placed?.point ? undefined : wordSpans(root, [itemIds.get(item)!]).at(-1);
        if (word) after(word, inlineNote(item, false));
        else {
            // The end of the verse: after its text, and any note already there.
            const el = inlineNote(item, block);
            el.classList.add('gil-inline-end');
            const prev = last.get(phrase);
            if (prev) prev.after(el);
            else phrase.append(el);
            last.set(phrase, el);
        }
        done.add(item);
    }
    return done;
}

export const MARK_ICON =
    '<svg viewBox="0 0 16 16" width="1em" height="1em" aria-hidden="true"><path d="M3 2.5h10a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H8l-3 2.5V11.5H3a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M5 5.5h6M5 8h4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';

/** Put the chapter's items in the page. `root` is the reader's #content. */
export function decorateGilyon(root: HTMLElement, data: ChapterAnnotations, ctx: GilyonContext): void {
    clearGilyon(root);
    if (!data.items.length) return;
    current = { data, ctx };
    data.items.forEach((item, i) => itemIds.set(item, String(i)));

    const phrases = [...root.querySelectorAll<HTMLElement>('.seltxt[data-verse]')];
    const phrasesOf = (verse: number) => phrases.filter((p) => ctx.verseIncludes(p.dataset.verse ?? '', verse));
    // Speeches tinted first: marking words after reads the text as it is then.
    decorateSpeeches(root, data.items, data.chapter, ctx.labels, phrasesOf, (v) => ctx.verseText?.(v) ?? null);
    placeWords(root, data, ctx);

    // The verse's last phrase: a verse spread over paragraphs ends there.
    const phraseOf = (verse: number) => phrasesOf(verse).at(-1);
    const inText = placeInline(
        root,
        data.items.filter((i) => i.inline && !!i.html && i.chapter === data.chapter && i.verse != null),
        phraseOf
    );

    const atPhrase = new Map<HTMLElement, GilyonItem[]>();
    const chapterLevel: GilyonItem[] = [];
    for (const item of data.items) {
        // Speeches are shown by their tint and the row of speakers.
        if (inText.has(item) || item.speech) continue;
        // A translation note on a verse of another chapter, as the Hebrew
        // counts them: anchor.ts brings it here where the Bible has it here.
        if (item.kind === 'translation' && item.verse != null && item.chapter !== data.chapter) continue;
        if (item.chapter !== data.chapter || item.verse == null) {
            chapterLevel.push(item);
            continue;
        }
        const phrase = phraseOf(item.verse);
        if (!phrase) {
            chapterLevel.push(item);
            continue;
        }
        const list = atPhrase.get(phrase) ?? [];
        list.push(item);
        atPhrase.set(phrase, list);
    }

    let n = 0;
    for (const [phrase, items] of atPhrase) {
        const key = String(n++);
        byMarker.set(key, items);
        const mark = document.createElement('button');
        mark.type = 'button';
        mark.className = 'gil-mark';
        mark.dataset.gilKey = key;
        mark.setAttribute('aria-expanded', 'false');
        mark.setAttribute('aria-label', `${ctx.labels.verseNotes} ${phrase.dataset.verse ?? ''}`);
        mark.innerHTML = MARK_ICON;
        // Before the notes written at the verse's end.
        phrase.insertBefore(mark, phrase.querySelector(':scope > .gil-inline-end'));
    }

    const view = readerView()!;
    if (chapterLevel.length) {
        const block = document.createElement('details');
        block.className = 'gil-chapter';
        block.innerHTML = chapterNotesHtml(chapterLevel, view);
        root.prepend(block);
    }

    const sources = document.createElement('details');
    sources.className = 'gil-sources';
    sources.innerHTML = sourcesHtml(view);
    root.append(sources);
}

/** The inside of the "Notes on this chapter" block (a details element). */
export function chapterNotesHtml(items: GilyonItem[], view: GilyonView): string {
    return `<summary>${esc(view.ctx.labels.chapterNotes)} <span class="gil-count">${items.length}</span></summary>${groupsHtml(
        items,
        view,
        true
    )}`;
}

/** The inside of the sources block (a details element). */
export function sourcesHtml(view: GilyonView): string {
    return `<summary>${esc(view.ctx.labels.sources)}</summary><ul>${[...view.data.shown.values()]
        .map(
            (c) =>
                `<li><strong>${esc(title(c, view))}</strong>${c.license ? ` · ${esc(c.license)}` : ''}${
                    view.data.items.some((i) => i.collection === c.key && i.machine) ? ` · ${esc(view.ctx.labels.machine)}` : ''
                }${
                    c.attribution ? `<br>${esc(c.attribution)}` : ''
                }</li>`
        )
        .join('')}</ul><p>Gilyon · <a href="https://gilyon.org" target="_blank" rel="noopener noreferrer">gilyon.org</a></p>`;
}

/** Open a reference a note links to (a.gil-ref's data-gil-ref). */
export function openGilyonRef(ref: string, ctx: GilyonContext): void {
    const r = parseRef(ref);
    if (!r || r.chapter == null) return;
    const verses: number[] = [];
    if (r.verse != null) {
        const end = r.endChapter === r.chapter || r.endChapter == null ? (r.endVerse ?? r.verse) : r.verse;
        for (let v = r.verse; v <= end; v++) verses.push(v);
    }
    ctx.openRef(r.book, r.chapter, verses);
}

function togglePanel(mark: HTMLElement, root: HTMLElement): void {
    if (!current) return;
    const key = mark.dataset.gilKey ?? '';
    const open = root.querySelector(`.gil-panel[data-gil-for="${key}"]`);
    if (open) {
        open.remove();
        mark.setAttribute('aria-expanded', 'false');
        showWords(root, byMarker.get(key) ?? [], false);
        return;
    }
    const items = byMarker.get(key);
    if (!items) return;
    const panel = document.createElement('div');
    panel.className = 'gil-panel';
    panel.dataset.gilFor = key;
    panel.innerHTML = groupsHtml(items, readerView()!, false);
    // Right after the verse, so it opens where it was asked for: a
    // paragraph may run for a whole section (a draft's prose). After any
    // panel already open there.
    let after: Element = mark.closest('.seltxt') ?? blockOf(mark, root);
    while (after.nextElementSibling?.classList.contains('gil-panel')) after = after.nextElementSibling;
    after.after(panel);
    mark.setAttribute('aria-expanded', 'true');
    showWords(root, items, true);
}

/** The words of a set of items, by their ids. */
function wordSpans(root: HTMLElement, ids: string[]): HTMLElement[] {
    const want = new Set(ids);
    return [...root.querySelectorAll<HTMLElement>('span.gil-w')].filter((s) =>
        (s.dataset.gilItems ?? '').split(' ').some((id) => want.has(id))
    );
}

/** While a verse's panel is open its items' words are shown (gil-on). */
function showWords(root: HTMLElement, items: GilyonItem[], on: boolean): void {
    const ids = items.map((i) => itemIds.get(i)!).filter(Boolean);
    for (const span of wordSpans(root, ids)) {
        if (on) span.classList.add('gil-on');
        else {
            // Still on for another open panel?
            const still = [...root.querySelectorAll<HTMLElement>('.gil-panel [data-gil-item]')].some((el) =>
                (el.dataset.gilItem ?? '').split(' ').some((id) => (span.dataset.gilItems ?? '').split(' ').includes(id))
            );
            if (!still) span.classList.remove('gil-on', 'gil-focus');
        }
    }
}

/** Point out one item: its words in the text and its entry in the panel. */
function focusItems(root: HTMLElement, ids: string[], scrollTo: 'words' | 'entry' | null): void {
    root.querySelectorAll('.gil-focus').forEach((el) => el.classList.remove('gil-focus'));
    const spans = wordSpans(root, ids);
    spans.forEach((s) => s.classList.add('gil-focus'));
    const entries = [...root.querySelectorAll<HTMLElement>('.gil-panel [data-gil-item]')].filter((el) =>
        (el.dataset.gilItem ?? '').split(' ').some((id) => ids.includes(id))
    );
    entries.forEach((el) => el.classList.add('gil-focus'));
    const target = scrollTo === 'words' ? spans[0] : scrollTo === 'entry' ? entries[0] : null;
    target?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

/** The reader's click handler calls this first; true when it was a Gilyon
 *  click (the reader then does nothing else with it). */
export function handleGilyonClick(target: HTMLElement, root: HTMLElement, e: Event): boolean {
    const mark = target.closest<HTMLElement>('.gil-mark');
    if (mark) {
        e.preventDefault();
        e.stopPropagation();
        togglePanel(mark, root);
        return true;
    }
    // A word of an open panel's item: point out its entry.
    const word = target.closest<HTMLElement>('span.gil-w.gil-on');
    if (word) {
        e.preventDefault();
        focusItems(root, (word.dataset.gilItems ?? '').split(' '), 'entry');
        return true;
    }
    // A speaker of the row: show only their speeches (again: all).
    const chip = target.closest<HTMLElement>('.gil-sp-chip');
    if (chip) {
        e.preventDefault();
        focusSpeaker(root, chip);
        return true;
    }
    const link = target.closest<HTMLElement>('a.gil-ref[data-gil-ref]');
    if (link) {
        e.preventDefault();
        if (current) openGilyonRef(link.dataset.gilRef ?? '', current.ctx);
        return true;
    }
    // An entry of a panel: point out its words.
    const entry = target.closest<HTMLElement>('.gil-panel [data-gil-item]');
    if (entry && !target.closest('a')) {
        focusItems(root, (entry.dataset.gilItem ?? '').split(' '), 'words');
        return true;
    }
    // A speech: who speaks to whom, for a moment; the tap goes on to the
    // verse as before (audio from there).
    const speech = target.closest<HTMLElement>('span.gil-sp');
    if (speech?.title) showSpeechTip(root, speech, e);
    return !!target.closest('.gil-panel, .gil-chapter, .gil-sources, .gil-inline, .gil-speakers');
}
