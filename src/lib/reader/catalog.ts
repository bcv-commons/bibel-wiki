export type CatalogDoc = {
    id: string;
    bookCode: string;
    h: string | null;
    toc: string | null;
    toc2: string | null;
    toc3: string | null;
    hasIntroduction?: boolean;
    versesByChapters?: Record<string, Record<string, string>>;
};

export type Catalog = {
    id: string;
    selectors: { lang: string; abbr: string };
    documents: CatalogDoc[];
};

export async function fetchCatalog(url: string): Promise<Catalog> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`fetch ${url}: ${res.status}`);
    return (await res.json()) as Catalog;
}

/** The chapters a book has, ascending. Most books have 1 to their last; a
 *  draft may have only some (20 to 50). */
export function chapterNumbers(doc: CatalogDoc): number[] {
    return Object.keys(doc.versesByChapters ?? {})
        .map((n) => parseInt(n, 10))
        .filter((n) => Number.isFinite(n))
        .sort((a, b) => a - b);
}

/** The chapter to open when `want` is asked for: itself when the book has
 *  it, else the next one it has, else its last. */
export function nearestChapter(doc: CatalogDoc, want: number): number {
    const all = chapterNumbers(doc);
    if (!all.length || all.includes(want)) return want;
    return all.find((n) => n > want) ?? all[all.length - 1];
}

export function chapterCount(doc: CatalogDoc): number {
    const vbc = doc.versesByChapters;
    if (!vbc) return 0;
    const nums = Object.keys(vbc)
        .map((n) => parseInt(n, 10))
        .filter((n) => Number.isFinite(n));
    return nums.length === 0 ? 0 : Math.max(...nums);
}
