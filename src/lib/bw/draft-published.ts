/**
 * The published text joined with a draft in one entry (drafts.toml
 * [draft.published]): one USFM or USX file per book, fetched when a chapter of it
 * is read and imported into Proskomma, which gives the chapter in the same
 * Sofria shape as every other Bible (as for DBT's USX, dbt-usx.ts).
 */

import { getProskomma, importUsxBook, isUsxBookLoaded, usxDocSetId } from "../reader/store"
import { pkfChapterSofria } from "../sofria/pkf"
import type { SofriaDoc } from "../sofria/types"
import type { DraftEdition } from "./drafts"

const pending = new Map<string, Promise<string | null>>()

/**
 * USFM with its cross-reference lines kept out of the verses. Some texts list
 * a passage's cross-references in a paragraph of their own after it, by
 * verse ("\m 1: \xt 2Kings 14,25\xt* * 2: \xt Nah 2-3\xt*"). Read as it
 * stands, that paragraph belongs to the verse before it and its references
 * become words of that verse: they would be read aloud, searched, and the
 * verse would no longer be the text its word alignment was made on. Such a
 * paragraph (nothing but \xt references and the verse numbers they belong
 * to) is marked as what it is, a line of references (\r).
 */
export function usfmReferenceLines(usfm: string): string {
  return usfm.replace(/^\\(m|p|pi|mi|nb)[ \t]+(.*\\xt .*)$/gm, (line, _marker, rest: string) =>
    /^(?:\d+[a-f]?|[\s,.;:*–-])*$/.test(rest.replace(/\\xt [^\\]*\\xt\*/g, "")) ? `\\r ${rest}` : line
  )
}

async function importBook(d: DraftEdition, book: string): Promise<string | null> {
  const p = d.published!
  const selectors = { lang: d.language, abbr: p.short.replace(/[^A-Za-z0-9]/g, "") || "pub" }
  const docSetId = usxDocSetId(selectors)
  if (isUsxBookLoaded(docSetId, book)) return docSetId
  const key = `${docSetId}:${book}`
  let job = pending.get(key)
  if (!job) {
    job = (async () => {
      const file = p.books[book]?.file
      if (!file) return null
      const res = await fetch(p.base + file)
      if (!res.ok) return null
      const text = await res.text()
      if (!isUsxBookLoaded(docSetId, book))
        importUsxBook(selectors, book, p.format === "usfm" ? usfmReferenceLines(text) : text, p.format)
      return docSetId
    })().catch(() => null)
    pending.set(key, job)
    job.then((id) => { if (!id) pending.delete(key) })
  }
  return job
}

/** One chapter of the published text, or null. */
export async function fetchPublishedDraftChapter(d: DraftEdition, book: string, chapter: number): Promise<SofriaDoc | null> {
  if (!d.published?.books[book]?.chapters.includes(chapter)) return null
  const docSetId = await importBook(d, book)
  if (!docSetId) return null
  try {
    return pkfChapterSofria(getProskomma(), docSetId, book, chapter)
  } catch {
    return null
  }
}
