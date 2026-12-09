/**
 * Draft Bible texts (config/drafts.toml): the Tanakh drafts of
 * https://github.com/global-tanakh, one repository per language, CC0.
 *
 * Each draft is an entry of its own in the language picker
 * ("dan-x-tanakh"), read like any other edition: a text provider "draft"
 * (text-edition.ts, chapter-doc.ts) and a book list (readerCatalog.ts). The
 * reader shows it on a grey background under a warning (Reader.svelte).
 *
 * Which books and chapters a draft has comes from
 * src/data/draft-editions.json (scripts/update-drafts.mjs, before every
 * build); a chapter's text is fetched live from the repository:
 *
 *   <BOOK>/<BOOK>_<CCC>.md    front matter (book, chapter, status, partial),
 *                             "# title", "## heading" lines, and one verse a
 *                             line: "chapter:verse<TAB>text"
 *
 * The format is the repositories' FORMAT.md.
 */
import generated from "../../data/draft-editions.json"
import type { Usj } from "../sofria/vendor/verse-text/helloao_to_usj.mjs"

export interface DraftEdition {
  /** The entry's code (the reader's "iso"): "dan-x-tanakh". */
  code: string
  repo: string
  branch: string
  /** The language's own code ("dan", "gsw") and BCP 47 tag ("da"). */
  language: string
  bcp47: string
  /** English and native language names. */
  name: string
  native: string
  /** "Draft" in the language (the chapters' own maturity word), if known. */
  draftWord: string | null
  books: Record<string, { name: string; chapters: number[] }>
}

const EDITIONS = new Map<string, DraftEdition>(
  Object.entries((generated as unknown as { editions: Record<string, Omit<DraftEdition, "code">> }).editions).map(
    ([code, e]) => [code, { ...e, code }],
  ),
)

export function draftEditions(): DraftEdition[] {
  return [...EDITIONS.values()]
}

/** The draft behind a reader language code, if it is one. */
export function draftFor(iso: string | null | undefined): DraftEdition | undefined {
  return iso ? EDITIONS.get(iso) : undefined
}

/** A draft's names for the picker and titles: English and native, each
 *  saying it is a draft. */
export function draftNames(d: DraftEdition): { n: string; v: string } {
  return { n: `${d.name} (Tanakh draft)`, v: `${d.native} (${d.draftWord ?? "draft"})` }
}

// ── One chapter ────────────────────────────────────────────────────────────

export interface DraftStatus {
  /** Label and value pairs, in the file's order and language
   *  ("Modenhed" → "Udkast"). */
  fields: Array<{ label: string; value: string }>
  /** The verses drafted so far, when the chapter is not whole ("1-3, 26"). */
  partial: string | null
}

export interface DraftChapter {
  title: string | null
  /** Headings and verses in reading order. */
  lines: Array<{ heading: string } | { verse: string; text: string }>
  status: DraftStatus
}

const STATUS_KEYS = ["maturity", "translation", "exegesis", "literary", "date"]

function jsonString(s: string): string {
  const t = s.trim()
  try {
    const v = JSON.parse(t)
    return typeof v === "string" ? v : t
  } catch {
    return t
  }
}

/** Parse a chapter's `.md`. Lines of no known form are left out. */
export function parseDraftChapter(md: string): DraftChapter {
  const rows = md.replace(/\r\n/g, "\n").split("\n")
  const values: Record<string, string> = {}
  let labels: string[] = []
  let partial: string | null = null
  let i = 0
  if (rows[0]?.trim() === "---") {
    for (i = 1; i < rows.length && rows[i].trim() !== "---"; i++) {
      const m = /^(\s*)([A-Za-z_]+):\s*(.*)$/.exec(rows[i])
      if (!m) continue
      const [, indent, key, value] = m
      if (indent && STATUS_KEYS.includes(key)) values[key] = jsonString(value)
      else if (key === "partial") partial = jsonString(value)
      else if (key === "status_labels") {
        try {
          labels = (JSON.parse(value) as unknown[]).map(String)
        } catch {
          labels = []
        }
      }
    }
    i++
  }
  let title: string | null = null
  const lines: DraftChapter["lines"] = []
  for (; i < rows.length; i++) {
    const row = rows[i]
    if (row.startsWith("## ")) lines.push({ heading: row.slice(3).trim() })
    else if (row.startsWith("# ")) title ??= row.slice(2).trim()
    else {
      const m = /^\d+:(\d+[a-z]?)\t(.*)$/.exec(row)
      if (m) lines.push({ verse: m[1], text: m[2].trim() })
    }
  }
  const fields = STATUS_KEYS.map((key, n) => ({ label: labels[n] ?? key, value: values[key] ?? "" })).filter(
    (f) => f.value,
  )
  return { title, lines, status: { fields, partial } }
}

/** The chapter as USJ: a section heading where the draft has one, and one
 *  paragraph of verses per section. (Poetry lines are kept in the source's
 *  layout, not in the text; a draft is shown as prose.) */
export function draftChapterToUsj(book: string, chapter: number, parsed: DraftChapter): Usj {
  const content: unknown[] = [
    { type: "book", marker: "id", code: book, content: [] },
    { type: "chapter", marker: "c", number: String(chapter) },
  ]
  let para: unknown[] = []
  const flush = () => {
    if (para.length) content.push({ type: "para", marker: "p", content: para })
    para = []
  }
  for (const line of parsed.lines) {
    if ("heading" in line) {
      flush()
      content.push({ type: "para", marker: "s1", content: [line.heading] })
      continue
    }
    if (para.length) para.push(" ")
    para.push({ type: "verse", marker: "v", number: line.verse })
    if (line.text) para.push(line.text)
  }
  flush()
  return { type: "USJ", version: "3.0", content }
}

export function draftChapterUrl(d: DraftEdition, book: string, chapter: number): string {
  return `https://raw.githubusercontent.com/${d.repo}/${d.branch}/${book}/${book}_${String(chapter).padStart(3, "0")}.md`
}

/** Where people read and review the chapter. */
export function draftChapterPage(d: DraftEdition, book: string, chapter: number): string {
  return `https://github.com/${d.repo}/blob/${d.branch}/${book}/${book}_${String(chapter).padStart(3, "0")}.md`
}

const chapterCache = new Map<string, Promise<DraftChapter | null>>()

/** One chapter of a draft, or null when it isn't drafted (yet). */
export function fetchDraftChapter(d: DraftEdition, book: string, chapter: number): Promise<DraftChapter | null> {
  const url = draftChapterUrl(d, book, chapter)
  let p = chapterCache.get(url)
  if (!p) {
    p = fetch(url)
      .then((r) => (r.ok ? r.text() : null))
      .then((md) => {
        const parsed = md ? parseDraftChapter(md) : null
        return parsed?.lines.some((l) => "verse" in l) ? parsed : null
      })
      .catch(() => null)
    chapterCache.set(url, p)
  }
  return p
}
