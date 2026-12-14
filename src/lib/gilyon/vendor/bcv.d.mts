export const VERSION: string;
export const DATASETS: Record<string, { repository: string; title: string; license: string; attribution: string; needs: string[]; optional: string[]; testaments: string[] }>;
export function clearCache(): void;
export class BcvFormatError extends Error {
    problems: string[];
}
export interface BcvCollection {
    id: string;
    manifestUrl: string;
    manifest: unknown;
    files: Map<string, unknown>;
    bytes: Map<string, Uint8Array>;
    report: Record<string, unknown> & { missing?: string[] };
}
export function convert(opts: {
    dataset: string;
    book: string;
    files?: Record<string, string>;
    text?: string | null;
    revisions?: Record<string, string>;
}): Promise<BcvCollection>;
export function load(opts: {
    dataset: string;
    book: string;
    revisions?: Record<string, string>;
    fetcher?: (url: string) => Promise<{ ok: boolean; status?: number | string; text: () => Promise<string> }>;
}): Promise<BcvCollection>;
