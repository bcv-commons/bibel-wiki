export const VERSION: string;
export const DATASETS: Record<string, { title: string; language: string; folder: string; license: string; attribution: string }>;
export function clearCache(): void;
export class UnfoldingwordFormatError extends Error {
    problems: string[];
}
export interface UnfoldingwordCollection {
    id: string;
    manifestUrl: string;
    manifest: unknown;
    files: Map<string, unknown>;
    bytes: Map<string, Uint8Array>;
    report: Record<string, unknown>;
}
export function load(opts: {
    dataset?: string;
    book: string;
    chapters?: number[] | null;
    revision?: string | null;
    fetcher?: typeof fetch;
}): Promise<UnfoldingwordCollection>;
