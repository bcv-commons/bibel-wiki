/**
 * The visitor's Gilyon choice: Off, one of the presets in config/gilyon.toml
 * (Reading, Study, Translator), or Custom, their own kinds and collections
 * (chosen on /settings/notes). Kept in localStorage; a visitor who never
 * chose follows the config's default, so a changed default reaches them.
 *
 * The reader re-places the annotations whenever `gilyonPrefs` changes.
 *
 *   setGilyonChoice('study')          a preset, or 'off'
 *   setGilyonChoice('custom')         Custom, starting from what is shown now
 *   setGilyonKind('entity', true)     changes Custom (and switches to it)
 *   setGilyonCollection('eng_tsk', false)
 *   setGilyonOtherLanguages(true)
 *   resetGilyonPrefs()                back to the default
 *
 * `gilyonCollections` lists the collections that cover the chapter on screen.
 */

import { derived, get, writable, type Readable } from 'svelte/store';
import {
    GILYON_DEFAULT_CHOICE,
    GILYON_DEFAULTS,
    GILYON_KINDS,
    GILYON_PRESETS,
    type GilyonKind,
    type GilyonPrefs
} from './config';
import type { CollectionInfo } from './load';

const browser = typeof window !== 'undefined';
const STORAGE_KEY = 'bw-gilyon';

/** Custom's own changes; what it leaves out follows the defaults. */
type Overrides = Partial<Omit<GilyonPrefs, 'kinds' | 'collections'>> & {
    kinds?: Partial<GilyonPrefs['kinds']>;
    collections?: GilyonPrefs['collections'];
};

interface Stored {
    choice?: string;
    custom?: Overrides;
}

function load(): Stored {
    if (!browser) return {};
    try {
        const s = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') ?? {};
        // Before presets, only the visitor's changes were stored.
        if (!('choice' in s) && Object.keys(s).length) return { choice: 'custom', custom: s };
        return s;
    } catch {
        return {};
    }
}

const stored = writable<Stored>(load());

if (browser) {
    stored.subscribe((s) => {
        try {
            if (s.choice) localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
            else localStorage.removeItem(STORAGE_KEY);
        } catch {
            /* private mode */
        }
    });
}

/** Merge changes over a base (Custom over the defaults). */
export function resolvePrefs(o: Overrides, d: GilyonPrefs = GILYON_DEFAULTS): GilyonPrefs {
    return {
        enabled: o.enabled ?? d.enabled,
        otherLanguages: o.otherLanguages ?? d.otherLanguages,
        alsoLanguages: o.alsoLanguages ?? d.alsoLanguages,
        kinds: { ...d.kinds, ...o.kinds },
        collections: { ...d.collections, ...o.collections }
    };
}

/** A choice's prefs. */
export function prefsFor(choice: string, custom: Overrides = {}): GilyonPrefs {
    if (choice === 'off') return { ...GILYON_DEFAULTS, enabled: false };
    if (choice === 'custom') return { ...resolvePrefs(custom), enabled: true };
    return GILYON_PRESETS[choice] ?? GILYON_DEFAULTS;
}

/** What is chosen: 'off', a preset's name or 'custom'. */
export const gilyonChoice: Readable<string> = derived(stored, (s) =>
    s.choice && (s.choice === 'off' || s.choice === 'custom' || s.choice in GILYON_PRESETS)
        ? s.choice
        : GILYON_DEFAULT_CHOICE
);

/** Whether the visitor has made a Custom choice yet. */
export const gilyonHasCustom: Readable<boolean> = derived(stored, (s) => !!s.custom);

/** The choices in effect. Read-only: change them with the setters. */
export const gilyonPrefs: Readable<GilyonPrefs> = derived([stored, gilyonChoice], ([s, choice]) =>
    prefsFor(choice, s.custom)
);

/** Custom as a whole set of prefs, every value written out. */
function asCustom(p: GilyonPrefs): Overrides {
    return {
        otherLanguages: p.otherLanguages,
        alsoLanguages: [...(p.alsoLanguages ?? [])],
        kinds: Object.fromEntries(GILYON_KINDS.map((k) => [k, p.kinds[k]])),
        collections: { ...p.collections }
    };
}

export function setGilyonChoice(choice: string): void {
    stored.update((s) => {
        if (choice !== 'custom' || s.custom) return { ...s, choice };
        // Custom starts from what is shown now (Off: from the default).
        const now = get(gilyonPrefs);
        return { choice, custom: asCustom(now.enabled ? now : GILYON_DEFAULTS) };
    });
}

/** Change Custom: from a preset, Custom starts from that preset. */
function changeCustom(change: (o: Overrides) => Overrides): void {
    stored.update((s) => {
        const choice = get(gilyonChoice);
        const now = get(gilyonPrefs);
        const base = choice === 'custom' ? (s.custom ?? {}) : asCustom(now.enabled ? now : GILYON_DEFAULTS);
        return { choice: 'custom', custom: change(base) };
    });
}

export function setGilyonOtherLanguages(on: boolean): void {
    changeCustom((o) => ({ ...o, otherLanguages: on }));
}

export function setGilyonKind(kind: GilyonKind, on: boolean): void {
    changeCustom((o) => ({ ...o, kinds: { ...o.kinds, [kind]: on } }));
}

export function setGilyonCollection(key: string, on: boolean): void {
    changeCustom((o) => ({ ...o, collections: { ...o.collections, [key]: on } }));
}

export function resetGilyonPrefs(): void {
    stored.set({});
}

/** The collections covering the chapter on screen, set by the reader. */
export const gilyonCollections = writable<CollectionInfo[]>([]);
