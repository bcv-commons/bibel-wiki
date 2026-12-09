/**
 * Site defaults for Gilyon annotations (config/gilyon.toml).
 */

import { parse } from 'smol-toml';
import raw from '../../../config/gilyon.toml?raw';

/** The kinds an annotation is sorted into for display (model.ts kindOf). */
export const GILYON_KINDS = ['intro', 'note', 'crossref', 'entity', 'speech'] as const;
export type GilyonKind = (typeof GILYON_KINDS)[number];

export interface GilyonPrefs {
    /** Show annotations at all. */
    enabled: boolean;
    /** Also collections worded in another language than the Bible shown. */
    otherLanguages: boolean;
    kinds: Record<GilyonKind, boolean>;
    /** Collection key → shown. A key not listed is shown. */
    collections: Record<string, boolean>;
}

interface RawConfig {
    catalogue?: string;
    defaults?: {
        enabled?: boolean;
        other_languages?: boolean;
        kinds?: Partial<Record<GilyonKind, boolean>>;
        collections?: Record<string, boolean>;
    };
}

const cfg = parse(raw) as RawConfig;

export const GILYON_CATALOGUE = cfg.catalogue ?? 'https://gilyon.org/collections/index.json';

export const GILYON_DEFAULTS: GilyonPrefs = {
    enabled: cfg.defaults?.enabled ?? true,
    otherLanguages: cfg.defaults?.other_languages ?? false,
    kinds: Object.fromEntries(
        GILYON_KINDS.map((k) => [k, cfg.defaults?.kinds?.[k] ?? true])
    ) as Record<GilyonKind, boolean>,
    collections: { ...(cfg.defaults?.collections ?? {}) }
};
