/**
 * Placing Gilyon items in the rendered chapter (the reader's #content).
 *
 *  - a verse with items gets a small marker at its end; tapping it opens a
 *    panel with the items under the paragraph, and tapping again closes it;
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

export interface GilyonLabels {
    chapterNotes: string;
    verseNotes: string;
    sources: string;
    speaker: string;
    names: string;
    machine: string;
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
    /** Does a phrase label ("2-3") include this verse. */
    verseIncludes: (label: string, verse: number) => boolean;
}

const PARTS = '.gil-mark, .gil-panel, .gil-chapter, .gil-sources';

/** Items behind each marker, by its key. */
let byMarker = new Map<string, GilyonItem[]>();
let current: { data: ChapterAnnotations; ctx: GilyonContext } | null = null;

export function clearGilyon(root: ParentNode): void {
    root.querySelectorAll(PARTS).forEach((el) => el.remove());
    byMarker = new Map();
    current = null;
}

/** A collection's title in the Bible's language, else the interface's. */
function title(c: CollectionInfo | undefined): string {
    if (!c || !current) return '';
    const t = c.title;
    return (current.data.lang && t[current.data.lang]) || t[current.ctx.lang] || t.en || Object.values(t)[0] || c.key;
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

function itemHtml(item: GilyonItem, ctx: GilyonContext, at: string | null): string {
    const parts: string[] = [];
    if (at) parts.push(`<span class="gil-at">${esc(at)}</span>`);
    if (item.kind === 'speech') {
        parts.push(`<span class="gil-label">${esc(ctx.labels.speaker)}: ${esc(item.label ?? '')}</span>`);
    } else if (item.words.length && (item.kind === 'note' || item.kind === 'crossref')) {
        parts.push(
            `<span class="gil-words" lang="${esc(item.wordsLang ?? '')}" dir="rtl">${esc(item.words.join(' '))}</span>`
        );
    }
    if (item.html) parts.push(`<div class="gil-body">${item.html}</div>`);
    if (item.machine) parts.push(`<span class="gil-machine">${esc(ctx.labels.machine)}</span>`);
    if (item.refs.length) parts.push(`<div class="gil-refs">${item.refs.map((r) => refHtml(r, ctx)).join('')}</div>`);
    return `<div class="gil-item gil-kind-${item.kind}" data-anchoring="${esc(item.anchoring.status)}${
        item.anchoring.tier ? `-${esc(item.anchoring.tier)}` : ''
    }">${parts.join(' ')}</div>`;
}

/** Items grouped by collection (catalogue order), kinds in a fixed order.
 *  People and places are one line of names per collection. */
function groupsHtml(items: GilyonItem[], ctx: GilyonContext, shown: Map<string, CollectionInfo>, withAt: boolean): string {
    const out: string[] = [];
    for (const [key, c] of shown) {
        const mine = items
            .filter((i) => i.collection === key)
            .sort((a, b) => (KIND_ORDER.get(a.kind)! - KIND_ORDER.get(b.kind)!) || (a.verse ?? 0) - (b.verse ?? 0));
        if (!mine.length) continue;
        const names = [...new Set(mine.filter((i) => i.kind === 'entity' && i.label).map((i) => i.label!))];
        const rest = mine.filter((i) => i.kind !== 'entity');
        const body = rest
            .map((i) => {
                const at = withAt
                    ? i.verse != null
                        ? refLabel(i.ref)
                        : null
                    : i.verseSpan;
                return itemHtml(i, ctx, at);
            })
            .join('');
        const namesHtml = names.length
            ? `<div class="gil-item gil-kind-entity"><span class="gil-label">${esc(ctx.labels.names)}:</span> ${names
                  .map(esc)
                  .join(' · ')}</div>`
            : '';
        out.push(
            `<section class="gil-group" data-gil-collection="${esc(key)}"><div class="gil-group-title">${esc(
                title(c)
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

const MARK_ICON =
    '<svg viewBox="0 0 16 16" width="1em" height="1em" aria-hidden="true"><path d="M3 2.5h10a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H8l-3 2.5V11.5H3a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M5 5.5h6M5 8h4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';

/** Put the chapter's items in the page. `root` is the reader's #content. */
export function decorateGilyon(root: HTMLElement, data: ChapterAnnotations, ctx: GilyonContext): void {
    clearGilyon(root);
    if (!data.items.length) return;
    current = { data, ctx };

    const phrases = [...root.querySelectorAll<HTMLElement>('.seltxt[data-verse]')];
    const atPhrase = new Map<HTMLElement, GilyonItem[]>();
    const chapterLevel: GilyonItem[] = [];
    for (const item of data.items) {
        if (item.chapter !== data.chapter || item.verse == null) {
            chapterLevel.push(item);
            continue;
        }
        // The verse's last phrase: a verse spread over paragraphs ends there.
        const phrase = phrases.filter((p) => ctx.verseIncludes(p.dataset.verse ?? '', item.verse!)).at(-1);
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
        phrase.appendChild(mark);
    }

    if (chapterLevel.length) {
        const block = document.createElement('details');
        block.className = 'gil-chapter';
        block.innerHTML = `<summary>${esc(ctx.labels.chapterNotes)} <span class="gil-count">${chapterLevel.length}</span></summary>${groupsHtml(
            chapterLevel,
            ctx,
            data.shown,
            true
        )}`;
        root.prepend(block);
    }

    const sources = document.createElement('details');
    sources.className = 'gil-sources';
    sources.innerHTML = `<summary>${esc(ctx.labels.sources)}</summary><ul>${[...data.shown.values()]
        .map(
            (c) =>
                `<li><strong>${esc(title(c))}</strong>${c.license ? ` · ${esc(c.license)}` : ''}${
                    c.attribution ? `<br>${esc(c.attribution)}` : ''
                }</li>`
        )
        .join('')}</ul><p>Gilyon · <a href="https://gilyon.org" target="_blank" rel="noopener noreferrer">gilyon.org</a></p>`;
    root.append(sources);
}

function togglePanel(mark: HTMLElement, root: HTMLElement): void {
    if (!current) return;
    const key = mark.dataset.gilKey ?? '';
    const open = root.querySelector(`.gil-panel[data-gil-for="${key}"]`);
    if (open) {
        open.remove();
        mark.setAttribute('aria-expanded', 'false');
        return;
    }
    const items = byMarker.get(key);
    if (!items) return;
    const panel = document.createElement('div');
    panel.className = 'gil-panel';
    panel.dataset.gilFor = key;
    panel.innerHTML = groupsHtml(items, current.ctx, current.data.shown, false);
    // Under the paragraph, after any panel already open there.
    let after: Element = blockOf(mark, root);
    while (after.nextElementSibling?.classList.contains('gil-panel')) after = after.nextElementSibling;
    after.after(panel);
    mark.setAttribute('aria-expanded', 'true');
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
    const link = target.closest<HTMLElement>('a.gil-ref[data-gil-ref]');
    if (link) {
        e.preventDefault();
        const r = parseRef(link.dataset.gilRef ?? '');
        if (r && r.chapter != null && current) {
            const verses: number[] = [];
            if (r.verse != null) {
                const end = r.endChapter === r.chapter || r.endChapter == null ? (r.endVerse ?? r.verse) : r.verse;
                for (let v = r.verse; v <= end; v++) verses.push(v);
            }
            current.ctx.openRef(r.book, r.chapter, verses);
        }
        return true;
    }
    return !!target.closest('.gil-panel, .gil-chapter, .gil-sources');
}
