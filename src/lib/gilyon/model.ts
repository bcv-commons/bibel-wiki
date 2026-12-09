/**
 * Gilyon files (https://gilyon.org/0.1/) and the items the reader shows.
 *
 * An annotation targets words of the Hebrew or Greek text. Each item is
 * placed at its verse (the selector's reference, which every selector
 * carries, or its fallback); its source word ids are kept, so anchor.ts can
 * place it on the translation's words where an alignment exists.
 */

import type { GilyonKind } from './config';
import { bodyToHtml } from './markdown';
import { parseRef } from './refs';

// ── The files ──────────────────────────────────────────────────────────────

export interface RawSelector {
    type: 'Passage' | 'Words' | 'Range' | 'Point' | string;
    ref?: string;
    words?: string[];
    first?: string;
    last?: string;
    after?: string;
    before?: string;
    check?: Record<string, string>;
    lexemes?: Record<string, string>;
}

export interface RawLink {
    rel: string;
    target?: { text?: string; selector?: RawSelector };
    entity?: string;
    label?: Record<string, string>;
}

export interface RawAnnotation {
    id: string;
    motivation?: string;
    category?: string[];
    target: {
        text?: string;
        selector: RawSelector;
        anchoring?: { status?: string; method?: string; tier?: string };
        fallback?: RawSelector;
    };
    links?: RawLink[];
    presentation?: { placement?: string };
    license?: string;
}

export interface RawAnnotationFile {
    gilyon: string;
    id: string;
    texts?: Record<string, { role?: string; edition?: string; versification?: string }>;
    annotations: RawAnnotation[];
}

export interface RawBodyFile {
    of?: string;
    meta?: { language?: string; license?: string };
    entries: Array<{
        annotation: string;
        body: Array<{ value: string; format?: string; translation?: { status?: string } }>;
    }>;
}

// ── What the reader shows ──────────────────────────────────────────────────

export interface GilyonItem {
    id: string;
    /** The collection's key (eng_tn). */
    collection: string;
    kind: GilyonKind;
    categories: string[];
    /** The reference the item is placed at ("JOS 1:2-9"). */
    ref: string;
    /** Chapter and first verse it is placed at; verse null for a chapter or
     *  book as a whole. */
    chapter: number | null;
    verse: number | null;
    /** The verse label ("2-9"), when the item spans verses. */
    verseSpan: string | null;
    /** The original-language words it is about, in order (from `check`). */
    words: string[];
    /** "hbo" or "grc", for the words. */
    wordsLang: string | null;
    /** The wording, as safe HTML; '' when there is none. */
    html: string;
    /** True when the wording is a machine translation. */
    machine: boolean;
    /** Passages it refers to. */
    refs: string[];
    /** A person, place or speaker's name, in the language chosen. */
    label: string | null;
    selectorType: string;
    /** The selector's source word ids: Words' words, Range's first and last,
     *  Point's after and before. */
    sourceIds: { words?: string[]; first?: string; last?: string; after?: string; before?: string };
    /** Where it sits in the translation on screen, when an alignment places
     *  it there (anchor.ts): the verse and the word positions in it (a
     *  Point: the words it follows). */
    placed?: { verse: number; positions: number[]; point: boolean };
    anchoring: { status: string; tier?: string; method?: string };
    /** The collection wants it shown in the text itself (presentation). */
    inline: boolean;
    license?: string;
}

/** Which kind an annotation is shown as. */
export function kindOf(a: RawAnnotation): GilyonKind {
    const cats = a.category ?? [];
    if (cats.includes('gilyon:note/introduction')) return 'intro';
    if (cats.includes('gilyon:note/translation')) return 'translation';
    if (a.motivation === 'identifying' || cats.some((c) => c.startsWith('gilyon:entity/'))) return 'entity';
    if (cats.some((c) => c.startsWith('gilyon:discourse/')) || a.links?.some((l) => l.rel === 'speaker'))
        return 'speech';
    if (a.motivation === 'linking') return 'crossref';
    return 'note';
}

const WORDS_LANG: Record<string, string> = { heb: 'hbo', grc: 'grc' };

function wordsOf(sel: RawSelector): string[] {
    const check = sel.check ?? {};
    const ids = sel.type === 'Range' ? [sel.first, sel.last] : (sel.words ?? []);
    const out = ids.map((id) => (id ? check[id] : undefined)).filter((w): w is string => !!w);
    // A range shows its first and last word: "first … last".
    return sel.type === 'Range' && out.length === 2 ? [out[0], '…', out[1]] : out;
}

function pickLabel(label: Record<string, string> | undefined, lang: string | null): string | null {
    if (!label) return null;
    return (lang && label[lang]) || label.en || Object.values(label)[0] || null;
}

/**
 * The items of one chapter file of one collection. `bodies` is that file's
 * body file in the language chosen (or null), `lang` the two-letter language
 * for names (labels).
 */
export function toItems(
    collection: string,
    file: RawAnnotationFile,
    bodies: RawBodyFile | null,
    lang: string | null
): GilyonItem[] {
    const bodyOf = new Map<string, RawBodyFile['entries'][number]['body']>();
    for (const e of bodies?.entries ?? []) bodyOf.set(e.annotation, e.body);

    const items: GilyonItem[] = [];
    for (const a of file.annotations ?? []) {
        const sel = a.target?.selector;
        const ref = sel?.ref ?? a.target?.fallback?.ref;
        const r = ref ? parseRef(ref) : null;
        if (!sel || !ref || !r) continue;
        const kind = kindOf(a);
        const body = bodyOf.get(a.id) ?? [];
        const html = body.map((b) => bodyToHtml(b.value, b.format)).join('');
        const named = a.links?.find((l) => l.rel === 'denotes' || l.rel === 'speaker');
        const refs = (a.links ?? [])
            .filter((l) => l.rel === 'crossReference' && l.target?.selector?.ref)
            .map((l) => l.target!.selector!.ref!);
        const span =
            r.verse != null && r.endVerse != null && (r.endVerse !== r.verse || r.endChapter !== r.chapter)
                ? r.endChapter !== r.chapter
                    ? `${r.verse}-${r.endChapter}:${r.endVerse}`
                    : `${r.verse}-${r.endVerse}`
                : null;
        items.push({
            id: a.id,
            collection,
            kind,
            categories: a.category ?? [],
            ref,
            chapter: r.chapter,
            verse: r.verse,
            verseSpan: span,
            words: wordsOf(sel),
            wordsLang: WORDS_LANG[a.target.text ?? ''] ?? null,
            html,
            machine: body.some((b) => b.translation?.status === 'machine'),
            refs,
            label: pickLabel(named?.label, lang),
            selectorType: sel.type,
            sourceIds:
                sel.type === 'Words'
                    ? { words: sel.words ?? [] }
                    : sel.type === 'Range'
                      ? { first: sel.first, last: sel.last }
                      : sel.type === 'Point'
                        ? { after: sel.after, before: sel.before }
                        : {},
            anchoring: {
                status: a.target.anchoring?.status ?? 'authored',
                tier: a.target.anchoring?.tier,
                method: a.target.anchoring?.method
            },
            inline: a.presentation?.placement === 'inline',
            license: a.license
        });
    }
    return items;
}

/** A collection of translation notes is for translators throughout: its
 *  introductions (often in a file of their own, for the book) are
 *  translation notes too, switched with them. `items`: all of one
 *  collection's items for the chapter. */
export function forTranslators(items: GilyonItem[]): GilyonItem[] {
    if (!items.some((i) => i.kind === 'translation')) return items;
    return items.map((i) => (i.kind === 'intro' || i.kind === 'note' ? { ...i, kind: 'translation' as const } : i));
}

/** Items worth showing: one with nothing to show (no wording, no
 *  references, no name) is left out. */
export function hasContent(item: GilyonItem): boolean {
    return !!item.html || item.refs.length > 0 || !!item.label;
}
