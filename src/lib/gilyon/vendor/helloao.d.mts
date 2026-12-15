export const VERSION: string;
export const COMMENTARIES: Record<string, { title: string; language: string; category: string; license: string; licenseUrl: string }>;
export class HelloaoFormatError extends Error {
    problems: string[];
}
export interface HelloaoCollection {
    id: string;
    manifestUrl: string;
    manifest: unknown;
    files: Map<string, unknown>;
    bytes: Map<string, Uint8Array>;
    report: { annotations: number; references: number; belowScore: number; damaged: string[]; empty: number[]; missing: number[] };
}
export function load(opts: {
    source: string;
    book: string;
    chapters?: number[] | null;
    minScore?: number;
    top?: number;
    fetcher?: typeof fetch;
}): Promise<HelloaoCollection>;
