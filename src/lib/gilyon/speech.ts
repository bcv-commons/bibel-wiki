/**
 * Who is speaking, shown in the text: each speech (a quotation of a Gilyon
 * collection with gilyon:discourse/quotation, joined with its hearers in
 * load.ts) is tinted in its speaker's colour, a speech inside another a
 * shade deeper. Above the chapter a row of its speakers: tapping one shows
 * only that speaker's speeches, and underlines what is said to them; tapping
 * it again shows all. Tapping a speech says who speaks to whom, for a moment.
 *
 * Where an alignment of the text on screen gives a speech's words
 * (anchor.ts speechSpans), the tint starts and ends at them. Elsewhere the
 * page finds the edges itself: a speech starting inside a verse starts at
 * its first quotation mark (else after its first colon, else with the
 * verse), and one ending inside a verse ends after its last quotation mark
 * (else with the verse). A speech inside another is tinted only where the
 * alignment gives its words. Verses are matched by number: Gilyon's verse
 * numbers are the Hebrew text's.
 */

import { esc } from './html';
import type { GilyonItem } from './model';
import { parseRef } from './refs';
import { unwrap, verseLayout, wordRanges, wrapRange, type VerseLayout } from './words';

export interface SpeechLabels {
    speakers: string;
    someone: string;
}

const QUOTE = /[“”„«»‘’‚‹›"「」『』]/;
const CLOSING = /[\s.,;:!?…’”»›"“)\]]/;
/** Is the quotation mark at `k` one that opens (space or start before it,
 *  a word after it) or closes (a word or punctuation before it)? */
function opens(text: string, k: number): boolean {
    return (k === 0 || /[\s(\[:—–-]/.test(text[k - 1])) && k + 1 < text.length && !/\s/.test(text[k + 1] === '\u00a0' ? text[k + 2] ?? ' ' : text[k + 1]);
}
function closes(text: string, k: number): boolean {
    return k > 0 && !/\s/.test(text[k - 1]);
}

/** Colours for speakers in the order they first speak; God has his own. */
const PALETTE = 8;

/** How a speaker is told apart: the same person in every speech. */
function speakerKey(item: GilyonItem): string {
    const s = item.speech!;
    // (Speakers nothing is known of are one "someone".)
    return s.speakerAcai ?? s.speakerId ?? s.speakerName ?? s.speakerLocal ?? s.speakerHbo ?? '?';
}

function speakerName(item: GilyonItem, labels: SpeechLabels): { text: string; hbo: boolean } {
    const s = item.speech!;
    if (s.speakerLocal) return { text: s.speakerLocal, hbo: false };
    if (s.speakerName) return { text: s.speakerName, hbo: false };
    if (s.speakerHbo) return { text: s.speakerHbo, hbo: true };
    return { text: labels.someone, hbo: false };
}

function tipText(item: GilyonItem, labels: SpeechLabels): string {
    const s = item.speech!;
    const who = speakerName(item, labels).text;
    const to = s.hearerLocal ?? [...new Set(s.hearerNames)].join(', ');
    return to ? `${who} → ${to}` : who;
}

/** Where a speech starts and ends in one verse's text (offsets), or null. */
function edges(
    item: GilyonItem,
    verse: number,
    chapter: number,
    layout: VerseLayout,
    verseText: string | null
): [number, number] | null {
    const text = layout.text;
    if (!text.trim()) return null;
    const r = parseRef(item.ref);
    if (!r || r.verse == null) return null;
    const firstVerse = item.here?.first ?? (r.chapter === chapter ? r.verse : 0);
    const lastVerse = item.here?.last ?? ((r.endChapter ?? r.chapter) === chapter ? (r.endVerse ?? r.verse) : 999);
    const span = item.speechSpans?.find((s) => s.verse === verse);
    const words = span && verseText ? wordRanges(layout, verseText) : null;

    let from = 0;
    let to = text.length;
    if (words && span) {
        if (span.from != null && words[span.from]) {
            from = words[span.from].start;
            // Back to the speech's opening quotation mark, when the words
            // between are the speech's own the alignment left unlinked
            // ("“Yes, the men …"): the nearest mark before, if it opens.
            let k = from - 1;
            while (k >= 0 && !QUOTE.test(text[k])) k--;
            if (k >= 0 && opens(text, k) && from - k < 40) from = k;
        }
        if (span.to != null && words[span.to]) {
            to = words[span.to].end;
            // On to its closing mark, likewise.
            let k = to;
            while (k < text.length && !QUOTE.test(text[k])) k++;
            if (k < text.length && closes(text, k) && k - to < 40) to = k + 1;
            while (to < text.length && CLOSING.test(text[to]) && !/\s/.test(text[to])) to++;
        }
    } else {
        if (item.speech!.level > 1) return null;
        const startsInside = verse === firstVerse && !/^[a-z]?\d{8}001/.test(item.sourceIds.first ?? '');
        if (startsInside) {
            const q = text.search(QUOTE);
            const colon = text.indexOf(':');
            if (q >= 0) from = q;
            else if (colon >= 0) from = colon + 1;
        }
        if (verse === lastVerse && text.search(QUOTE) >= 0) {
            let k = text.length - 1;
            while (k > from && !QUOTE.test(text[k])) k--;
            if (k > from) {
                to = k + 1;
                while (to < text.length && CLOSING.test(text[to]) && !/\s/.test(text[to])) to++;
            }
        }
    }
    while (from < to && /\s/.test(text[from])) from++;
    return from < to ? [from, to] : null;
}

/**
 * Tint the chapter's speeches and put the row of speakers above the text.
 * `phrasesOf` gives a verse's phrases, `verseText` the text the alignment
 * was checked on.
 */
export function decorateSpeeches(
    root: HTMLElement,
    items: GilyonItem[],
    chapter: number,
    labels: SpeechLabels,
    phrasesOf: (verse: number) => HTMLElement[],
    verseText: (verse: number) => string | null
): void {
    const speeches = items
        .filter((i) => i.speech?.role === 'quotation')
        .sort((a, b) => a.speech!.level - b.speech!.level || (a.verse ?? 0) - (b.verse ?? 0));
    if (!speeches.length) return;

    // Colours by speaker, in the order they first speak.
    const colour = new Map<string, string>();
    const name = new Map<string, { text: string; hbo: boolean }>();
    const acaiOf = new Map<string, string | null>();
    const counts = new Map<string, Map<string, { n: { text: string; hbo: boolean }; count: number }>>();
    for (const i of [...speeches].sort((a, b) => (a.verse ?? 0) - (b.verse ?? 0))) {
        const key = speakerKey(i);
        if (!colour.has(key)) colour.set(key, i.speech!.divine ? 'd' : String((colour.size % PALETTE) + 1));
        // The speaker's name on the row: the one most of their speeches
        // give (a name in the reader's language before a Hebrew one).
        const n = speakerName(i, labels);
        const tally = (counts.get(key) ?? counts.set(key, new Map()).get(key))!;
        const id = `${n.hbo ? 'h' : 'l'}${n.text}`;
        tally.set(id, { n, count: (tally.get(id)?.count ?? 0) + 1 });
        if (!acaiOf.get(key)) acaiOf.set(key, i.speech!.speakerAcai);
    }
    for (const [key, tally] of counts)
        name.set(key, [...tally.values()].reduce((a, b) => (a.n.hbo !== b.n.hbo ? (a.n.hbo ? b : a) : b.count > a.count ? b : a)).n);

    const tinted = new Set<string>();
    for (const item of speeches) {
        const r = parseRef(item.ref);
        if (!r || r.verse == null) continue;
        const first = item.here ? item.here.first || 1 : r.chapter === chapter ? r.verse : 1;
        const last = item.here?.last ?? ((r.endChapter ?? r.chapter) === chapter ? (r.endVerse ?? r.verse) : 999);
        const key = speakerKey(item);
        for (let v = first; v <= last; v++) {
            const phrases = phrasesOf(v);
            if (!phrases.length) {
                if (last === 999) break;
                continue;
            }
            const layout = verseLayout(phrases);
            const at = edges(item, v, chapter, layout, verseText(v));
            if (!at) continue;
            const s = item.speech!;
            wrapRange(layout, at[0], at[1], () => {
                const el = document.createElement('span');
                el.className = 'gil-sp';
                el.dataset.sp = colour.get(key)!;
                el.dataset.spKey = key;
                el.dataset.spLevel = String(s.level);
                if (s.hearerAcai.length) el.dataset.spTo = s.hearerAcai.join(' ');
                el.title = tipText(item, labels);
                return el;
            });
            tinted.add(key);
        }
    }
    if (!tinted.size) return;

    const row = document.createElement('div');
    row.className = 'gil-speakers';
    row.innerHTML = `<span class="gil-speakers-title">${esc(labels.speakers)}</span> ${[...colour]
        .filter(([key]) => tinted.has(key))
        .map(([key, c]) => {
            const n = name.get(key)!;
            const acai = acaiOf.get(key);
            return `<button type="button" class="gil-sp-chip" data-sp="${esc(c)}" data-sp-key="${esc(key)}"${
                acai ? ` data-sp-acai="${esc(acai)}"` : ''
            } aria-pressed="false"><span class="gil-sp-dot" aria-hidden="true"></span><span${
                n.hbo ? ' lang="hbo" dir="rtl"' : ''
            }>${esc(n.text)}</span></button>`;
        })
        .join('')}`;
    root.prepend(row);
}

/** Show one speaker's speeches, and what is said to them; again: all. */
export function focusSpeaker(root: HTMLElement, chip: HTMLElement): void {
    const key = chip.dataset.spKey ?? '';
    const on = root.dataset.gilSpFocus !== key;
    root.querySelectorAll<HTMLElement>('.gil-sp-chip').forEach((c) => c.setAttribute('aria-pressed', String(on && c === chip)));
    root.querySelectorAll('.gil-sp-on, .gil-sp-to').forEach((el) => el.classList.remove('gil-sp-on', 'gil-sp-to'));
    if (!on) {
        delete root.dataset.gilSpFocus;
        root.style.removeProperty('--gil-sp-focus');
        return;
    }
    root.dataset.gilSpFocus = key;
    root.dataset.gilSpFocusColour = chip.dataset.sp ?? '';
    const acai = chip.dataset.spAcai;
    root.querySelectorAll<HTMLElement>('span.gil-sp').forEach((el) => {
        if (el.dataset.spKey === key) el.classList.add('gil-sp-on');
        else if (acai && (el.dataset.spTo ?? '').split(' ').includes(acai)) el.classList.add('gil-sp-to');
    });
}

let tipTimer: ReturnType<typeof setTimeout> | undefined;

/** Who speaks to whom, for a moment, by the speech tapped. */
export function showSpeechTip(root: HTMLElement, span: HTMLElement, e: Event): void {
    root.querySelector('.gil-sp-tip')?.remove();
    clearTimeout(tipTimer);
    const tip = document.createElement('div');
    tip.className = 'gil-sp-tip';
    tip.dataset.sp = span.dataset.sp ?? '';
    tip.setAttribute('role', 'status');
    tip.textContent = span.title;
    const box = root.getBoundingClientRect();
    const p = e as MouseEvent;
    const x = (p.clientX ?? span.getBoundingClientRect().left) - box.left;
    const y = (p.clientY ?? span.getBoundingClientRect().top) - box.top;
    tip.style.left = `${Math.max(8, Math.min(x - 40, box.width - 200))}px`;
    tip.style.top = `${y - 44}px`;
    root.appendChild(tip);
    tipTimer = setTimeout(() => tip.remove(), 2500);
}

export function clearSpeeches(root: HTMLElement): void {
    unwrap(root, 'span.gil-sp');
    root.querySelectorAll('.gil-speakers, .gil-sp-tip').forEach((el) => el.remove());
    delete root.dataset.gilSpFocus;
    delete root.dataset.gilSpFocusColour;
}
