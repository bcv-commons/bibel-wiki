/**
 * Gilyon files (https://gilyon.org/0.1/) and the items the reader shows.
 *
 * An annotation targets words of the Hebrew or Greek text. Each item is
 * placed at its verse (the selector's reference, which every selector
 * carries, or its fallback); its source word ids are kept, so anchor.ts can
 * place it on the translation's words where an alignment exists.
 */

import { esc } from './html';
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
    /** Composite: several selectors together. */
    items?: RawSelector[];
}

export interface RawLink {
    rel: string;
    target?: { text?: string; selector?: RawSelector };
    entity?: string;
    label?: Record<string, string>;
    /** Where an English label comes from: "acai" a name, "gloss" the
     *  dictionary words of the naming words (a description). */
    'x-labelBasis'?: string;
    /** The person has a proper name (the bcv adapter's mark). */
    'x-named'?: boolean;
    /** How the linked words refer to the person: "explicit" (a name or
     *  noun), "pronominal", "subject" (a verb). Only explicit ones name. */
    'x-kind'?: string;
    /** The linked words give the speaker's proper name, somewhere in the
     *  book (not the words naming them at the speech). */
    'x-properName'?: boolean;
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
    /** The source dataset's own fields (Gilyon keeps them as they were). */
    source?: Record<string, unknown>;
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
    /** Its reference counts verses as English Bibles do (a note tied to
     *  verses, not to Hebrew or Greek words), not as the original texts. */
    english?: boolean;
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
    /** The name is known in Hebrew or Greek only (anchor.ts gives the Bible's own
     *  word for it where it can). */
    labelHbo?: boolean;
    /** The ACAI id of the person or place named, when the item has one. */
    entityAcai?: string | null;
    /** Its bcv-entity id, and how the word names it (entity mentions'
     *  `source.kind`: explicit, pronominal, subject, other). */
    entityId?: string | null;
    mention?: string | null;
    selectorType: string;
    /** The selector's source word ids: Words' words, Range's first and last,
     *  Point's after and before, a Composite's of each part. */
    sourceIds: SourceIds;
    /** Where it sits in the translation on screen, when an alignment places
     *  it there (anchor.ts): the verse and the word positions in it (a
     *  Point: the words it follows). */
    placed?: { verse: number; positions: number[]; point: boolean };
    anchoring: { status: string; tier?: string; method?: string };
    /** The collection wants it shown in the text itself (presentation). */
    inline: boolean;
    license?: string;
    /** A speech (gilyon:discourse/quotation) or who it is said to
     *  (gilyon:discourse/addressee): load.ts joins the two, and dom.ts tints
     *  the speech's words by its speaker. */
    speech?: SpeechInfo;
    /** A speech's words in the translation, verse by verse, where an
     *  alignment gives them (anchor.ts): the first and last word position
     *  in that verse, null where the speech runs on from the verse before
     *  or into the next. */
    speechSpans?: SpeechSpan[];
    /** The verses a speech has on the page, as the Bible on screen numbers
     *  them (anchor.ts): 0 and 999 where it began before or runs on. */
    here?: { first: number; last: number };
}

export interface SourceIds {
    words?: string[];
    first?: string;
    last?: string;
    after?: string;
    before?: string;
    parts?: SourceIds[];
}

export interface SpeechSpan {
    verse: number;
    from: number | null;
    to: number | null;
}

export interface SpeechInfo {
    role: 'quotation' | 'addressee';
    /** The quotation's id, the same in both collections ("q01238"). */
    quotation: string;
    /** 1 for a speech, 2 or more for one inside another. */
    level: number;
    /** Who speaks: the source's identifier (bcv-speaker:…), an ACAI id
     *  (acai:person:Joshua.2) where one is known, and a name. */
    speakerId: string | null;
    speakerAcai: string | null;
    speakerName: string | null;
    /** The speaker's name in the Hebrew text, when nothing better is known. */
    speakerHbo: string | null;
    /** The words of the text that name the speaker. */
    speakerWords: string[];
    /** Who it is said to: ACAI ids, names, the words that name them. */
    hearerAcai: string[];
    hearerNames: string[];
    hearerWords: string[];
    /** The speaker is God (the source's `divine`). */
    divine: boolean;
    /** For names in the Bible's own words (anchor.ts): each one's entity
     *  (bcv-entity:…), whether it is a named person or group (an ACAI
     *  name), and their labels by language. */
    speakerEntity: string | null;
    speakerNamed: boolean;
    /** The words that give the speaker's proper name, in the book. */
    speakerNameWords?: string[];
    /** Words at the speech that refer to the speaker without naming them
     *  (a pronoun, a verb): a last resort before a Hebrew name. */
    speakerWeakWords?: string[];
    speakerLabels: Record<string, string>;
    hearerEntity: string | null;
    hearerNamed: boolean;
    hearerLabels: Record<string, string>;
    /** The names as the Bible on screen words them, where its alignment
     *  gives them. */
    speakerLocal?: string | null;
    hearerLocal?: string | null;
}

/** A speech's details from its links and source fields. */
function speechOf(a: RawAnnotation, cats: string[]): SpeechInfo | undefined {
    const role = cats.includes('gilyon:discourse/quotation')
        ? 'quotation'
        : cats.includes('gilyon:discourse/addressee')
          ? 'addressee'
          : null;
    if (!role) return undefined;
    const src = a.source ?? {};
    const links = a.links ?? [];
    const of = (rel: string) => links.filter((l) => l.rel === rel);
    const acai = (ls: RawLink[]) => ls.map((l) => l.entity).filter((e): e is string => !!e && e.startsWith('acai:'));
    // A name before a description: ACAI's, then an entity's, then a gloss of
    // the words that name them.
    const rank = (l: RawLink) => (l['x-labelBasis'] === 'acai' ? 0 : l.entity ? 1 : 2);
    const en = (ls: RawLink[]) =>
        [...ls]
            .sort((a, b) => rank(a) - rank(b))
            .map((l) => l.label?.en)
            .filter((n): n is string => !!n);
    /** One name per person: the best of each entity's links. */
    const enEach = (ls: RawLink[]) => {
        const out: string[] = [];
        const seen = new Set<string>();
        for (const l of [...ls].sort((a, b) => rank(a) - rank(b))) {
            const n = l.label?.en;
            if (n && !seen.has(n.toLowerCase())) {
                seen.add(n.toLowerCase());
                out.push(n);
            }
        }
        return out;
    };
    // The words naming them at the speech: not a pronoun or a verb.
    const words = (ls: RawLink[]) =>
        ls
            .filter((l) => !l['x-properName'] && (!l['x-kind'] || l['x-kind'] === 'explicit'))
            .flatMap((l) => l.target?.selector?.words ?? []);
    const weakWords = (ls: RawLink[]) =>
        ls
            .filter((l) => !l['x-properName'] && !!l['x-kind'] && l['x-kind'] !== 'explicit')
            .flatMap((l) => l.target?.selector?.words ?? []);
    const isNamed = (ls: RawLink[]) => ls.some((l) => l['x-labelBasis'] === 'acai' || l['x-named'] === true);
    const speakers = of('speaker');
    const hearers = of('addressee');
    return {
        role,
        quotation: String(src.quotation ?? a.id.split('/').pop() ?? a.id),
        level: Number(src.level ?? 1) || 1,
        speakerId: speakers.find((l) => l.entity && !l.entity.startsWith('acai:'))?.entity ?? acai(speakers)[0] ?? null,
        speakerAcai: acai(speakers)[0] ?? null,
        speakerName: en(speakers)[0] ?? null,
        // The person's own name (the entity's) before the words naming them here.
        speakerHbo:
            [...speakers]
                .sort((a, b) => Number(!a.entity) - Number(!b.entity))
                .map((l) => l.label?.hbo ?? l.label?.arc)
                .find((n) => !!n) ?? null,
        speakerWords: words(speakers),
        hearerAcai: acai(hearers),
        hearerNames: enEach(hearers.filter((l) => l.entity)).length ? enEach(hearers.filter((l) => l.entity)) : en(hearers).slice(0, 1),
        hearerWords: words(hearers),
        divine: src.divine === true,
        speakerEntity: speakers.find((l) => l.entity?.startsWith('bcv-entity:'))?.entity ?? null,
        speakerNamed: isNamed(speakers),
        speakerWeakWords: weakWords(speakers),
        speakerNameWords: speakers.filter((l) => l['x-properName']).flatMap((l) => l.target?.selector?.words ?? []),
        speakerLabels: labelsOf(speakers),
        hearerEntity: hearers.find((l) => l.entity?.startsWith('bcv-entity:'))?.entity ?? null,
        hearerNamed: isNamed(hearers),
        hearerLabels: labelsOf(hearers)
    };
}

/** The links' labels by language, a name before a description. */
function labelsOf(links: RawLink[]): Record<string, string> {
    const out: Record<string, string> = {};
    const rank = (l: RawLink) => (l['x-labelBasis'] === 'acai' ? 0 : l.entity ? 1 : 2);
    for (const l of [...links].sort((a, b) => rank(a) - rank(b)))
        for (const [lang, text] of Object.entries(l.label ?? {})) if (text && !(lang in out)) out[lang] = text;
    return out;
}

/** Which kind an annotation is shown as. */
export function kindOf(a: RawAnnotation): GilyonKind {
    const cats = a.category ?? [];
    if (cats.includes('gilyon:discourse/quotation') || cats.includes('gilyon:discourse/addressee')) return 'speech';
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
    // The parts of a Composite: "one … another".
    if (sel.type === 'Composite') return (sel.items ?? []).map(wordsOf).filter((w) => w.length).flatMap((w, i) => (i ? ['…', ...w] : w));
    const check = sel.check ?? {};
    const ids = sel.type === 'Range' ? [sel.first, sel.last] : (sel.words ?? []);
    const out = ids.map((id) => (id ? check[id] : undefined)).filter((w): w is string => !!w);
    // A range shows its first and last word: "first … last".
    return sel.type === 'Range' && out.length === 2 ? [out[0], '…', out[1]] : out;
}

function idsOf(sel: RawSelector): SourceIds {
    if (sel.type === 'Words') return { words: sel.words ?? [] };
    if (sel.type === 'Range') return { first: sel.first, last: sel.last };
    if (sel.type === 'Point') return { after: sel.after, before: sel.before };
    if (sel.type === 'Composite') return { parts: (sel.items ?? []).map(idsOf) };
    return {};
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
        // The name: from a link worded in the language chosen or English
        // where there is one (an entity may be named twice, once in Hebrew).
        const namers = (a.links ?? []).filter((l) => (l.rel === 'denotes' || l.rel === 'speaker') && l.label);
        const named = namers.find((l) => (lang && l.label?.[lang]) || l.label?.en) ?? namers[0];
        // Cross-references, less those the body links to already.
        const refs = (a.links ?? [])
            .filter((l) => l.rel === 'crossReference' && l.target?.selector?.ref)
            .map((l) => l.target!.selector!.ref!)
            .filter((x) => !html.includes(`data-gil-ref="${esc(x)}"`));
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
            ...(file.texts?.[a.target.text ?? '']?.versification === 'eng' ? { english: true } : {}),
            verseSpan: span,
            words: wordsOf(sel),
            wordsLang: WORDS_LANG[a.target.text ?? ''] ?? null,
            html,
            machine: body.some((b) => b.translation?.status === 'machine'),
            refs,
            label: pickLabel(named?.label, lang),
            labelHbo: !!named?.label && !(lang && named.label[lang]) && !named.label.en && !!(named.label.hbo ?? named.label.arc ?? named.label.grc),
            entityAcai: a.links?.find((l) => l.rel === 'denotes' && l.entity?.startsWith('acai:'))?.entity ?? null,
            entityId: a.links?.find((l) => l.rel === 'denotes' && l.entity?.startsWith('bcv-entity:'))?.entity ?? null,
            mention: typeof a.source?.kind === 'string' ? a.source.kind : null,
            selectorType: sel.type,
            sourceIds: idsOf(sel),
            anchoring: {
                status: a.target.anchoring?.status ?? 'authored',
                tier: a.target.anchoring?.tier,
                method: a.target.anchoring?.method
            },
            inline: a.presentation?.placement === 'inline',
            license: a.license,
            speech: speechOf(a, a.category ?? [])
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
    return !!item.html || item.refs.length > 0 || !!item.label || !!item.speech;
}

/**
 * A chapter's speeches made whole: each quotation gets the names and the
 * hearers of its addressee row (same quotation id), and a speaker or hearer
 * still without a name gets the name of the words that name them, where an
 * entity collection gives it (`names`: word id → ACAI id and name). The
 * addressee rows themselves are left out, and so are speeches of other
 * collections when quotations are there (ACAI's speakers), so a speech is
 * shown once.
 */
export function joinSpeeches(
    items: GilyonItem[],
    names: Map<string, { acai: string | null; name: string }>
): GilyonItem[] {
    const every = items.filter((i) => i.speech?.role === 'quotation');
    // Beside the speaker layer's quotations, another collection's speeches
    // (ACAI's) are left out.
    const layer = new Set(every.filter((i) => i.speech!.speakerId?.startsWith('bcv-speaker:')).map((i) => i.collection));
    const quotations = layer.size ? every.filter((i) => layer.has(i.collection)) : every;
    if (!quotations.length) return items.filter((i) => i.speech?.role !== 'addressee');
    const rows = new Map<string, SpeechInfo>();
    for (const i of items) if (i.speech?.role === 'addressee') rows.set(i.speech.quotation, i.speech);
    const named = (ids: string[]) => ids.map((w) => names.get(w)).find((n) => !!n);
    // Names learnt for a speaker anywhere in the chapter, for its other speeches.
    const bySpeaker = new Map<string, { acai: string | null; name: string }>();
    const joined = quotations.map((i) => {
        const s = i.speech!;
        const row = rows.get(s.quotation);
        const word = named(s.speakerWords);
        const speech: SpeechInfo = {
            ...s,
            speakerAcai: s.speakerAcai ?? row?.speakerAcai ?? word?.acai ?? null,
            speakerName: s.speakerName ?? row?.speakerName ?? word?.name ?? null,
            hearerAcai: row?.hearerAcai ?? [],
            hearerNames: row?.hearerNames.length
                ? row.hearerNames
                : (row?.hearerWords ?? []).map((w) => names.get(w)?.name).filter((n): n is string => !!n),
            hearerWords: row?.hearerWords ?? [],
            speakerEntity: s.speakerEntity ?? row?.speakerEntity ?? null,
            speakerNamed: s.speakerNamed || !!row?.speakerNamed,
            speakerLabels: { ...(row?.speakerLabels ?? {}), ...s.speakerLabels },
            hearerEntity: row?.hearerEntity ?? null,
            hearerNamed: !!row?.hearerNamed,
            hearerLabels: row?.hearerLabels ?? {}
        };
        if (speech.speakerId && speech.speakerName)
            bySpeaker.set(speech.speakerId, { acai: speech.speakerAcai, name: speech.speakerName });
        return { ...i, speech };
    });
    // A speech with no speaker id, named by the very words that name an
    // identified speaker elsewhere in the chapter: the same speaker.
    const wordsKey = (s: SpeechInfo) => [...s.speakerWords].sort().join(' ');
    // (Where they name two, the one they name most often.)
    const usesOfWords = new Map<string, Map<string, { s: SpeechInfo; n: number }>>();
    for (const i of joined) {
        const s = i.speech!;
        if (!s.speakerId || !s.speakerWords.length) continue;
        const ids = usesOfWords.get(wordsKey(s)) ?? new Map<string, { s: SpeechInfo; n: number }>();
        ids.set(s.speakerId, { s, n: (ids.get(s.speakerId)?.n ?? 0) + 1 });
        usesOfWords.set(wordsKey(s), ids);
    }
    const idOfWords = new Map<string, SpeechInfo>();
    for (const [k, ids] of usesOfWords) idOfWords.set(k, [...ids.values()].reduce((a, b) => (b.n > a.n ? b : a)).s);
    const identified = joined.map((i) => {
        const s = i.speech!;
        const owner = s.speakerWords.length ? idOfWords.get(wordsKey(s)) : undefined;
        // Words that name another speaker more often (the source at odds
        // with itself) do not name this one.
        if (s.speakerId && owner && owner.speakerId !== s.speakerId) return { ...i, speech: { ...s, speakerWords: [] } };
        const twin = !s.speakerId ? owner : undefined;
        if (!twin) return i;
        return {
            ...i,
            speech: {
                ...s,
                speakerId: twin.speakerId,
                speakerAcai: s.speakerAcai ?? twin.speakerAcai,
                speakerName: s.speakerName ?? twin.speakerName,
                speakerHbo: twin.speakerHbo ?? s.speakerHbo,
                divine: s.divine || twin.divine
            }
        };
    });
    const filled = identified.map((i) => {
        const s = i.speech!;
        const known = s.speakerId ? bySpeaker.get(s.speakerId) : undefined;
        return known && !s.speakerName ? { ...i, speech: { ...s, speakerName: known.name, speakerAcai: s.speakerAcai ?? known.acai } } : i;
    });
    // The same speech from two collections (the speaker layer and ACAI's):
    // one, the one that says most, with the hearers either has.
    const score = (s: SpeechInfo) =>
        (s.speakerName ? 4 : 0) + (s.hearerNames.length ? 2 : 0) + (s.speakerAcai ? 1 : 0);
    const range = (i: GilyonItem) => [(i.sourceIds.first ?? '').replace(/^[a-z]/, ''), (i.sourceIds.last ?? '').replace(/^[a-z]/, '')];
    const who = (s: SpeechInfo) => s.speakerAcai ?? s.speakerName ?? s.speakerId;
    const same = (a: GilyonItem, b: GilyonItem) => {
        const [a1, a2] = range(a);
        const [b1, b2] = range(b);
        const overlap = a1 && b1 ? a1 <= b2 && b1 <= a2 : a.ref === b.ref;
        return overlap && a.speech!.level === b.speech!.level && who(a.speech!) === who(b.speech!) && !!who(a.speech!);
    };
    const kept: GilyonItem[] = [];
    for (const i of [...filled].sort((a, b) => score(b.speech!) - score(a.speech!))) {
        const at = kept.findIndex((k) => same(k, i));
        if (at < 0) {
            kept.push(i);
            continue;
        }
        const k = kept[at].speech!;
        const o = i.speech!;
        kept[at] = {
            ...kept[at],
            speech: {
                ...k,
                speakerAcai: k.speakerAcai ?? o.speakerAcai,
                hearerAcai: k.hearerAcai.length ? k.hearerAcai : o.hearerAcai,
                hearerNames: k.hearerNames.length ? k.hearerNames : o.hearerNames,
                hearerWords: k.hearerWords.length ? k.hearerWords : o.hearerWords,
                hearerEntity: k.hearerEntity ?? o.hearerEntity,
                hearerNamed: k.hearerNamed || o.hearerNamed,
                hearerLabels: Object.keys(k.hearerLabels).length ? k.hearerLabels : o.hearerLabels,
                speakerEntity: k.speakerEntity ?? o.speakerEntity,
                divine: k.divine || o.divine
            }
        };
    }
    kept.sort((a, b) => (range(a)[0] < range(b)[0] ? -1 : 1));
    return [...items.filter((i) => i.kind !== 'speech'), ...kept];
}

/** Entity (bcv-entity:…) → the words that name it explicitly in the
 *  chapter (a name or noun, not a pronoun), from entity mentions. */
export function explicitMentions(items: GilyonItem[]): Map<string, string[]> {
    const out = new Map<string, string[]>();
    for (const i of items) {
        if (i.kind !== 'entity' || !i.entityId || i.mention !== 'explicit') continue;
        out.set(i.entityId, [...(out.get(i.entityId) ?? []), ...(i.sourceIds.words ?? [])]);
    }
    return out;
}

/** Word id → the entity it names (ACAI id and name), from entity items. */
export function wordNames(items: GilyonItem[]): Map<string, { acai: string | null; name: string }> {
    const out = new Map<string, { acai: string | null; name: string }>();
    for (const i of items) {
        // (Not a name known in Hebrew or Greek only.)
        if (i.kind !== 'entity' || !i.label || i.labelHbo || !i.sourceIds.words) continue;
        for (const w of i.sourceIds.words) if (!out.has(w)) out.set(w, { acai: i.entityAcai ?? null, name: i.label });
    }
    return out;
}
