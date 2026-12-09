/**
 * The visitor's Gilyon choices: on/off, which kinds, which collections, and
 * whether collections in other languages are shown. Defaults come from
 * config/gilyon.toml; only what the visitor changed is stored (localStorage),
 * so a changed default still reaches everyone who never touched that switch.
 *
 * The reader re-places the annotations whenever this store changes, so a
 * switch in the interface only has to call one of the setters below:
 *
 *   setGilyonEnabled(false)
 *   setGilyonKind('entity', true)
 *   setGilyonCollection('eng_tsk', false)
 *   setGilyonOtherLanguages(true)
 *   resetGilyonPrefs()
 *
 * `gilyonCollections` lists the collections that cover the chapter on screen
 * (title, language, license), for a switch per collection.
 */

import { derived, writable, type Readable } from 'svelte/store';
import { GILYON_DEFAULTS, type GilyonKind, type GilyonPrefs } from './config';
import type { CollectionInfo } from './load';

const browser = typeof window !== 'undefined';
const STORAGE_KEY = 'bw-gilyon';

/** What the visitor changed; everything else follows the defaults. */
type Overrides = Partial<Omit<GilyonPrefs, 'kinds' | 'collections'>> & {
    kinds?: Partial<GilyonPrefs['kinds']>;
    collections?: GilyonPrefs['collections'];
};

function loadOverrides(): Overrides {
    if (!browser) return {};
    try {
        return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') ?? {};
    } catch {
        return {};
    }
}

const overrides = writable<Overrides>(loadOverrides());

if (browser) {
    overrides.subscribe((o) => {
        try {
            if (Object.keys(o).length) localStorage.setItem(STORAGE_KEY, JSON.stringify(o));
            else localStorage.removeItem(STORAGE_KEY);
        } catch {
            /* private mode */
        }
    });
}

/** Merge the visitor's changes over the defaults. */
export function resolvePrefs(o: Overrides, d: GilyonPrefs = GILYON_DEFAULTS): GilyonPrefs {
    return {
        enabled: o.enabled ?? d.enabled,
        otherLanguages: o.otherLanguages ?? d.otherLanguages,
        kinds: { ...d.kinds, ...o.kinds },
        collections: { ...d.collections, ...o.collections }
    };
}

/** The choices in effect. Read-only: change them with the setters. */
export const gilyonPrefs: Readable<GilyonPrefs> = derived(overrides, (o) => resolvePrefs(o));

export function setGilyonEnabled(on: boolean): void {
    overrides.update((o) => ({ ...o, enabled: on }));
}

export function setGilyonOtherLanguages(on: boolean): void {
    overrides.update((o) => ({ ...o, otherLanguages: on }));
}

export function setGilyonKind(kind: GilyonKind, on: boolean): void {
    overrides.update((o) => ({ ...o, kinds: { ...o.kinds, [kind]: on } }));
}

export function setGilyonCollection(key: string, on: boolean): void {
    overrides.update((o) => ({ ...o, collections: { ...o.collections, [key]: on } }));
}

export function resetGilyonPrefs(): void {
    overrides.set({});
}

/** The collections covering the chapter on screen, set by the reader. */
export const gilyonCollections = writable<CollectionInfo[]>([]);
