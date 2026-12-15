/**
 * Site defaults for Gilyon annotations (config/gilyon.toml): the presets a
 * visitor chooses from, and the one used until they choose.
 */

import { parse } from 'smol-toml';
import raw from '../../../config/gilyon.toml?raw';

/** The kinds an annotation is sorted into for display (model.ts kindOf). */
export const GILYON_KINDS = ['intro', 'note', 'translation', 'crossref', 'entity', 'speech'] as const;
export type GilyonKind = (typeof GILYON_KINDS)[number];

export interface GilyonPrefs {
    /** Show annotations at all. */
    enabled: boolean;
    /** Also collections worded in another language than the Bible shown. */
    otherLanguages: boolean;
    /** Also collections in these languages (two-letter), beside the Bible's. */
    alsoLanguages?: string[];
    kinds: Record<GilyonKind, boolean>;
    /** Collection key → shown. A key not listed is shown. */
    collections: Record<string, boolean>;
}

interface RawConfig {
    catalogue?: string;
    preset?: string;
    presets?: Record<string, { kinds?: string[]; other_languages?: boolean; also_languages?: string[] }>;
    collections?: Record<string, boolean>;
    near_languages?: Record<string, string[]>;
    adapted?: Record<string, RawAdapted>;
}

interface RawAdapted {
    adapter?: string;
    resource?: string;
    dataset?: string;
    revisions?: Record<string, string>;
    kinds?: string[];
    yields_to?: string;
    top?: number;
    title?: Record<string, string>;
    license?: string;
    attribution?: string;
    books?: string[] | 'all';
    languages?: Record<string, string>;
}

/** A collection read from its publisher's files by an adapter (load.ts). */
export interface AdaptedConfig {
    key: string;
    /** aquifer: Bible Aquifer's notes, a file per book and language. bcv: a
     *  bcv-commons dataset of the Hebrew Bible and the Greek New Testament.
     *  helloao: the Free Use Bible API's cross-references and commentaries,
     *  a file per chapter. unfoldingword: its Translation Notes, a file per
     *  book, with the original's words a file per chapter. */
    adapter: 'aquifer' | 'bcv' | 'helloao' | 'unfoldingword';
    /** The publisher's resource (aquifer, helloao) or dataset (bcv,
     *  unfoldingword). */
    resource: string;
    /** Revisions read, when pinned (bcv), by dataset repository; else the
     *  latest. */
    revisions?: Record<string, string>;
    /** Cross-references (helloao): at most so many per verse, the best
     *  first. */
    top?: number;
    /** The kinds it holds, when known: it is not fetched when none of them
     *  is shown. */
    kinds: GilyonKind[] | null;
    /** A catalogue collection's key: this one is left out for the books
     *  that one covers (the same annotations, said more fully there). */
    yieldsTo?: string;
    title: Record<string, string>;
    license?: string;
    attribution?: string;
    /** Book codes, or null for every book (bcv: those its dataset covers). */
    books: string[] | null;
    /** Two-letter language → the publisher's code. */
    languages: Record<string, string>;
}

const cfg = parse(raw) as RawConfig;

export const GILYON_CATALOGUE = cfg.catalogue ?? 'https://gilyon.org/collections/index.json';

/** The languages (two-letter) whose notes a Bible also gets when it has
 *  none in its own, by the Bible's three-letter language. */
export const GILYON_NEAR_LANGUAGES: Record<string, string[]> = { ...(cfg.near_languages ?? {}) };

/** The books the bcv-commons datasets cover: the Hebrew Bible … */
const HEBREW_BIBLE = (
    'GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM ' +
    'EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL'
).split(' ');

/** … and the New Testament (on the Greek text). */
export const GREEK_NT = 'MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV'.split(' ');

export const GILYON_ADAPTED: AdaptedConfig[] = Object.entries(cfg.adapted ?? {})
    .filter(([, a]) => ((a.adapter === 'aquifer' || a.adapter === 'helloao') && a.resource) || ((a.adapter === 'bcv' || a.adapter === 'unfoldingword') && a.dataset))
    .map(([key, a]) => {
        const all = a.books === 'all' || !a.books;
        const covered = [...HEBREW_BIBLE, ...GREEK_NT];
        return {
            key,
            adapter: a.adapter as AdaptedConfig['adapter'],
            resource: (a.adapter === 'bcv' || a.adapter === 'unfoldingword' ? a.dataset : a.resource)!,
            revisions: a.revisions,
            top: a.top,
            kinds: a.kinds ? GILYON_KINDS.filter((k) => a.kinds!.includes(k)) : null,
            yieldsTo: a.yields_to,
            title: a.title ?? { en: key },
            license: a.license,
            attribution: a.attribution,
            books: a.adapter === 'bcv' ? (all ? covered : (a.books as string[]).filter((b) => covered.includes(b))) : all ? null : (a.books as string[]),
            languages: a.languages ?? {}
        };
    });

/** Collections on or off in every preset. */
const COLLECTIONS = { ...(cfg.collections ?? {}) };

function presetPrefs(p: { kinds?: string[]; other_languages?: boolean; also_languages?: string[] }): GilyonPrefs {
    const kinds = new Set(p.kinds ?? []);
    return {
        enabled: true,
        otherLanguages: p.other_languages ?? false,
        alsoLanguages: p.also_languages ?? [],
        kinds: Object.fromEntries(GILYON_KINDS.map((k) => [k, kinds.has(k)])) as Record<GilyonKind, boolean>,
        collections: { ...COLLECTIONS }
    };
}

/** The presets, in the config's order. */
export const GILYON_PRESETS: Record<string, GilyonPrefs> = Object.fromEntries(
    Object.entries(cfg.presets ?? {}).map(([name, p]) => [name, presetPrefs(p)])
);

/** "off", a preset's name or "custom": what a visitor can choose. */
export const GILYON_CHOICES = ['off', ...Object.keys(GILYON_PRESETS), 'custom'];

/** The choice until a visitor makes one. */
export const GILYON_DEFAULT_CHOICE =
    cfg.preset && (cfg.preset === 'off' || cfg.preset in GILYON_PRESETS) ? cfg.preset : (Object.keys(GILYON_PRESETS)[0] ?? 'off');

/** Whatever is chosen by default, as prefs. */
export const GILYON_DEFAULTS: GilyonPrefs =
    GILYON_DEFAULT_CHOICE === 'off'
        ? { ...presetPrefs({}), enabled: false }
        : GILYON_PRESETS[GILYON_DEFAULT_CHOICE] ?? presetPrefs({ kinds: [...GILYON_KINDS] });
