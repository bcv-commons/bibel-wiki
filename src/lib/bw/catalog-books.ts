/**
 * A language's editions and the books each has, from the CDN catalogue's
 * books.json (bcv-commons/bibles pipeline/core/generate_catalog_books.py):
 *
 *   { iso, entries: { "d:AYLELA": { n, books: [{ code, n, t, c, ch? }] } } }
 *
 * `c` is the number of chapters, `ch` the chapters themselves when they are
 * not 1 to c (a portion: some psalms). Fetched once per language.
 */

import { pkfUrl } from "./pkf-url"

export interface CatalogBook {
  code: string
  n?: string
  t?: "ot" | "nt"
  c?: number
  ch?: number[]
}

interface BooksFile {
  entries?: Record<string, { books?: CatalogBook[] }>
}

const cache = new Map<string, Promise<BooksFile | null>>()

function loadBooksFile(iso: string): Promise<BooksFile | null> {
  let p = cache.get(iso)
  if (!p) {
    p = fetch(pkfUrl(`/catalog/${iso[0]}/${iso}/books.json`))
      .then((r) => (r.ok ? (r.json() as Promise<BooksFile>) : null))
      .catch(() => null)
    cache.set(iso, p)
  }
  return p
}

/** The books of the DBT Bible a fileset belongs to ("AYLELAP_ET-usx" is
 *  AYLELA's), or null when the catalogue doesn't list it. */
export async function dbtFilesetBooks(iso: string, filesetId: string): Promise<CatalogBook[] | null> {
  const file = await loadBooksFile(iso)
  let best: { key: string; books: CatalogBook[] } | null = null
  for (const [key, e] of Object.entries(file?.entries ?? {})) {
    if (!key.startsWith("d:") || !e.books?.length) continue
    const bible = key.slice(2)
    if (filesetId.startsWith(bible) && (!best || bible.length > best.key.length)) best = { key: bible, books: e.books }
  }
  return best?.books ?? null
}

/** A book's chapters as the catalogue gives them. */
export function chaptersOfBook(b: CatalogBook): number[] {
  if (b.ch?.length) return b.ch
  return Array.from({ length: b.c ?? 0 }, (_, i) => i + 1)
}
