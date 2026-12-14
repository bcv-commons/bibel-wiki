export const VERSION: string;
export const DATASETS: Record<string, { repository: string; file: string; title: string; license: string; attribution: string; columns: string[] }>;
export class BcvFormatError extends Error {
    problems: string[];
}
export interface BcvCollection {
    id: string;
    manifestUrl: string;
    manifest: unknown;
    files: Map<string, unknown>;
    bytes: Map<string, Uint8Array>;
    report: { annotations: number; named: number; far: number; unresolved: number };
}
export function convert(opts: { dataset: string; book: string; text: string; revision?: string }): Promise<BcvCollection>;
export function load(opts: { dataset: string; book: string; revision?: string; fetcher?: typeof fetch }): Promise<BcvCollection>;
