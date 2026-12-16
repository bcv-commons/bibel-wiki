export const VERSION: string;
export const RESOURCES: Record<string, { title: string; category: string; language: string; license: string; attribution: string }>;
export class AquiferFormatError extends Error {
    problems: string[];
}
export interface AdaptedCollection {
    id: string;
    manifestUrl: string;
    manifest: unknown;
    files: Map<string, unknown>;
    bytes: Map<string, Uint8Array>;
    report: { notes: number; anchored: number; stale: string[]; missing?: string[]; languages: Record<string, number> };
}
export function load(opts: {
    resource: string;
    book: string;
    languages?: string[];
    revision?: string;
    anchors?: string | null;
    fetcher?: typeof fetch;
}): Promise<AdaptedCollection>;
/** Let go of the files kept in memory (the last 12 read). */
export function clearCache(): void;
