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
 *   <BOOK>/<BOOK>_<CCC>.align its word alignment to the Hebrew, a row a
 *                             verse: "verse<TAB>content links<TAB>function
 *                             links<TAB>profile"; "# text <sha256>" of the
 *                             .md's verse lines, so a stale one is refused
 *   <BOOK>/<BOOK>_<CCC>.notes notes, a line each: "chapter:verse<TAB>kind
 *                             <TAB>anchor token<TAB>text" (Markdown)

 * Poetry lines come from bcv-commons/bsb-poetry-lines (each line a range of
 * Hebrew words), placed through the alignment.
 *
 * The format is the repositories' FORMAT.md.
 */
import generated from "../../data/draft-editions.json"
import type { Usj } from "../sofria/vendor/verse-text/helloao_to_usj.mjs"
import { tokenize } from "../sofria/vendor/verse-text/tokenize.js"
import { bodyToHtml } from "../gilyon/markdown"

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
  /** Where a chapter is reviewed, "{book}" and "{chapter}" to fill in. */
  review: string | null
  books: Record<string, { name: string; chapters: number[] }>
  /** A published text joined with the draft in this entry (drafts.toml
   *  [draft.published]): its books, shown as published. */
  published?: DraftPublished
}

export interface DraftPublished {
  name: string
  /** A few letters for the picker ("ELW"). */
  short: string
  credit: string
  licence: string
  format: "usfm" | "usx"
  /** The folder of its files, pinned to a commit. */
  base: string
  books: Record<string, { file: string; name: string; chapters: number[] }>
}

/** Is this chapter the published text's (not the draft's)? */
export function isPublishedChapter(d: DraftEdition | undefined, book: string, chapter: number): boolean {
  return !!d?.published?.books[book]?.chapters.includes(chapter)
}

/** A book's chapters in the entry: the published text's and the draft's. */
export function entryBooks(d: DraftEdition): Record<string, { name: string; chapters: number[] }> {
  const out: Record<string, { name: string; chapters: number[] }> = {}
  for (const [code, b] of Object.entries(d.books)) out[code] = { name: b.name, chapters: [...b.chapters] }
  for (const [code, b] of Object.entries(d.published?.books ?? {})) {
    const chapters = [...new Set([...(out[code]?.chapters ?? []), ...b.chapters])].sort((x, y) => x - y)
    out[code] = { name: b.name, chapters }
  }
  return out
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
  if (d.published)
    return { n: `${d.name} (${d.published.short} + Tanakh draft)`, v: `${d.native} (${d.published.short} + ${d.draftWord ?? "draft"})` }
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

/** Where a verse's poetry lines begin: the token each line begins at, and
 *  its level (1, 2, …). Verse number → its lines, in order. */
export type PoetryLayout = Map<number, Array<{ at: number; level: number }>>

/** Character offsets of a verse's tokens (the tokenizer the alignments
 *  count with), and whether a token is followed by punctuation (a line
 *  never begins after a word that ends a clause by its punctuation). */
function tokenOffsets(text: string): number[] {
  const out: number[] = []
  for (const m of text.matchAll(/[\p{L}\p{M}]+/gu)) {
    const toks = tokenize(m[0]) as string[]
    if (toks.length > 1 && toks.join("") === m[0]) {
      let at = m.index!
      for (const t of toks) {
        out.push(at)
        at += t.length
      }
    } else for (let i = 0; i < toks.length; i++) out.push(m.index!)
  }
  return out
}

/** A verse cut into its lines: the text before the first line (it goes on
 *  the line before), then each line with its level. A line begins after the
 *  space before its first word, so punctuation that opens it (a quotation
 *  mark) goes with it. */
export function cutLines(
  text: string,
  lines: Array<{ at: number; level: number }>,
): { before: string; lines: Array<{ text: string; level: number }> } {
  const offsets = tokenOffsets(text)
  const cuts = lines
    .filter((l) => l.at >= 0 && l.at < offsets.length)
    .map((l) => {
      let at = offsets[l.at]
      const space = text.slice(0, at).search(/\s\S*$/)
      if (l.at > 0 && space >= 0) at = space + 1
      return { at: l.at === 0 ? 0 : at, level: l.level }
    })
    .sort((a, b) => a.at - b.at)
    .filter((c, i, all) => i === 0 || c.at > all[i - 1].at)
  if (!cuts.length) return { before: text, lines: [] }
  return {
    before: text.slice(0, cuts[0].at).trim(),
    lines: cuts.map((c, i) => ({ text: text.slice(c.at, cuts[i + 1]?.at ?? text.length).trim(), level: c.level })),
  }
}

const POEM = (level: number) => `q${Math.min(Math.max(level, 1), 4)}`

/** The chapter as USJ: a section heading where the draft has one, prose in
 *  one paragraph per section, and poetry one line a paragraph (q1, q2 …) as
 *  every other text in the reader has it, where `poetry` places its lines. */
export function draftChapterToUsj(book: string, chapter: number, parsed: DraftChapter, poetry?: PoetryLayout | null): Usj {
  const content: unknown[] = [
    { type: "book", marker: "id", code: book, content: [] },
    { type: "chapter", marker: "c", number: String(chapter) },
  ]
  let marker = "p"
  let para: unknown[] = []
  const flush = () => {
    if (para.length) content.push({ type: "para", marker, content: para })
    para = []
  }
  const open = (m: string) => {
    flush()
    marker = m
  }
  const add = (...items: unknown[]) => {
    const real = items.filter((x) => x !== "")
    if (para.length && real.length) para.push(" ")
    para.push(...real)
  }
  for (const line of parsed.lines) {
    if ("heading" in line) {
      open("p")
      content.push({ type: "para", marker: "s1", content: [line.heading] })
      continue
    }
    const verse = { type: "verse", marker: "v", number: line.verse }
    const layout = poetry?.get(parseInt(line.verse, 10))
    const cut = layout?.length ? cutLines(line.text, layout) : null
    if (!cut?.lines.length) {
      // Prose: in the paragraph it is in, once poetry has ended.
      if (marker !== "p") open("p")
      add(verse, line.text)
      continue
    }
    // Words before the verse's first line run on in the line before (or
    // stand as prose, a psalm's title).
    if (cut.before) add(verse, cut.before)
    cut.lines.forEach((l, i) => {
      open(POEM(l.level))
      if (i === 0 && !cut.before) add(verse, l.text)
      else add(l.text)
    })
  }
  flush()
  return { type: "USJ", version: "3.0", content }
}

export function draftChapterUrl(d: DraftEdition, book: string, chapter: number): string {
  return `https://raw.githubusercontent.com/${d.repo}/${d.branch}/${book}/${book}_${String(chapter).padStart(3, "0")}.md`
}

/** The chapter in the review site, where anyone can help review it. */
export function draftReviewUrl(d: DraftEdition, book: string, chapter: number): string | null {
  return d.review ? d.review.replaceAll("{book}", book).replaceAll("{chapter}", String(chapter)) : null
}

/** Where people read the chapter's file. */
export function draftChapterPage(d: DraftEdition, book: string, chapter: number): string {
  return `https://github.com/${d.repo}/blob/${d.branch}/${book}/${book}_${String(chapter).padStart(3, "0")}.md`
}

const textCache = new Map<string, Promise<string | null>>()

/** A file of a draft repository as text, once per visit; null when it
 *  isn't there. */
function fetchText(url: string): Promise<string | null> {
  let p = textCache.get(url)
  if (!p) {
    p = fetch(url)
      .then((r) => (r.ok ? r.text() : null))
      .catch(() => null)
    textCache.set(url, p)
  }
  return p
}

/** One chapter of a draft, or null when it isn't drafted (yet). */
export async function fetchDraftChapter(d: DraftEdition, book: string, chapter: number): Promise<DraftChapter | null> {
  const md = await fetchText(draftChapterUrl(d, book, chapter))
  const parsed = md ? parseDraftChapter(md) : null
  return parsed?.lines.some((l) => "verse" in l) ? parsed : null
}

// ── Its notes ──────────────────────────────────────────────────────────────

/** T text-critical, E exegetical, H cross-reference, N to the reviewers. */
export interface DraftNote {
  verse: string
  kind: string
  /** The note's text as safe HTML (its Markdown kept). */
  html: string
}

export function parseDraftNotes(text: string): DraftNote[] {
  const out: DraftNote[] = []
  for (const row of text.replace(/\r\n/g, "\n").split("\n")) {
    if (!row || row.startsWith("#")) continue
    const [verse, kind, , ...rest] = row.split("\t")
    const body = rest.join("\t").trim()
    if (!/^\d+:\d+/.test(verse ?? "") || !body) continue
    out.push({ verse: verse.trim(), kind: (kind ?? "").trim(), html: bodyToHtml(body, "text/markdown") })
  }
  return out
}

/** A chapter's notes, in verse order; [] when it has none. */
export async function fetchDraftNotes(d: DraftEdition, book: string, chapter: number): Promise<DraftNote[]> {
  const text = await fetchText(draftChapterUrl(d, book, chapter).replace(/\.md$/, ".notes"))
  return text ? parseDraftNotes(text) : []
}

// ── Its alignment ──────────────────────────────────────────────────────────

/** One verse's links, in the shape the parallel view reads
 *  (wordAlignment.ts VerseAlignment): content links by the Hebrew content
 *  word's ordinal, function links by the function word's. The ordinals are
 *  the same as part-alignments' (one MACULA index). */
export interface DraftVerseAlignment {
  compact: string
  fn?: string
}

export interface DraftAlignment {
  /** Verse number → its links. */
  verses: Map<number, DraftVerseAlignment>
  /** Verse number → its verse text, as the alignment counts its words. */
  texts: Map<number, string>
  /** The profile letters of every verse: a script, b agent, h a person,
   *  j a model's judgement, s moved after an edit (unchecked). */
  profiles: string[]
}

/** The `# text` checksum of a chapter: SHA-256 of its verse lines as
 *  "chapter:verse:text", joined by newlines (FORMAT.md section 2). */
async function textHash(md: string): Promise<string | null> {
  if (typeof crypto === "undefined" || !crypto.subtle) return null
  const lines = md
    .replace(/\r\n/g, "\n")
    .split("\n")
    .filter((l) => /^\d+:\d+[a-z]?\t/.test(l))
    .map((l) => l.replace("\t", ":"))
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(lines.join("\n")))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

/** Parse an `.align` against its `.md`: null when either is missing or the
 *  alignment was made for another version of the text. */
export async function parseDraftAlignment(md: string, align: string): Promise<DraftAlignment | null> {
  const want = /^# text ([0-9a-f]{64})\s*$/m.exec(align)?.[1]
  if (!want || (await textHash(md)) !== want) return null
  const texts = new Map<number, string>()
  for (const line of parseDraftChapter(md).lines) if ("verse" in line) texts.set(parseInt(line.verse, 10), line.text)
  const verses = new Map<number, DraftVerseAlignment>()
  const profiles: string[] = []
  for (const row of align.split("\n")) {
    if (!row || row.startsWith("#")) continue
    const [verse, main = "", fn = "", profile = ""] = row.split("\t")
    const n = parseInt(verse, 10)
    if (!Number.isFinite(n) || !texts.has(n)) continue
    verses.set(n, fn.trim() ? { compact: main.trim(), fn: fn.trim() } : { compact: main.trim() })
    if (profile.trim()) profiles.push(profile.trim())
  }
  return { verses, texts, profiles }
}

// ── Its poetry ─────────────────────────────────────────────────────────────

/** The Hebrew word index the drafts were aligned against: per verse, its
 *  content words and its function words in order (an alignment's ordinals
 *  count in these lists). Pinned as the drafts' own documentation says. */
const KEYS_BASE =
  "https://huggingface.co/datasets/bcv-commons/compact-alignments/resolve/115830822e155b5cce71f902481aa9092fa9670e/_index"

const jsonCache = new Map<string, Promise<unknown>>()
function fetchJson<T>(url: string): Promise<T | null> {
  let p = jsonCache.get(url)
  if (!p) {
    p = fetch(url)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
    jsonCache.set(url, p)
  }
  return p as Promise<T | null>
}

/** The poetry lines of the BSB as ranges of source words
 *  (bcv-commons/bsb-poetry-lines, pinned): one file per book. */
const POETRY_BASE =
  "https://huggingface.co/datasets/bcv-commons/bsb-poetry-lines/resolve/e694cfb80e8e8ce4d04a1aa6988bbbfac897d518"

/** One poetry line: its first and last source word (MACULA ids, Hebrew
 *  ones parts, inclusive), null for a line with no source words of its own
 *  (it runs on in the line before). */
export interface PoetryLine {
  first: string | null
  last: string | null
  level: number
}

/**
 * Where a chapter's poetry lines begin in the draft: at the earliest draft
 * word linked to any Hebrew word in the line's range, moved back over the
 * words just before it that are linked to nothing (an article, "Der" before
 * "HERR"), as far as punctuation. A line that begins with its verse's first
 * Hebrew word begins with the verse. A line no linked word reaches, or that
 * would begin before the line before it, runs on in that line; a chapter
 * with no alignment is prose.
 */
export function poetryLayout(
  lines: PoetryLine[],
  chapter: number,
  keys: Record<string, string[]>,
  fnKeys: Record<string, string[]>,
  book: string,
  align: DraftAlignment,
): PoetryLayout {
  const out: PoetryLayout = new Map()
  const linked = new Map<number, Map<string, number[]>>()
  const linksOf = (verse: number) => {
    let m = linked.get(verse)
    if (!m) {
      m = verseWordLinks(align.verses.get(verse), keys[`${book} ${chapter}:${verse}`], fnKeys[`${book} ${chapter}:${verse}`])
      for (const [id, pos] of m) if (!pos.length) m.delete(id)
      linked.set(verse, m)
    }
    return m
  }
  const verseOf = (id: string) => (Number(id.slice(2, 5)) === chapter ? Number(id.slice(5, 8)) : null)
  for (const { first, last, level } of lines) {
    if (!first || !last) continue
    // The line begins in the first of its verses where a word is linked.
    const from = verseOf(first) ?? (first.slice(2, 5) < String(chapter).padStart(3, "0") ? 1 : null)
    const to = verseOf(last) ?? (last.slice(2, 5) > String(chapter).padStart(3, "0") ? 999 : null)
    if (from == null || to == null) continue
    // A line that begins with its verse begins where the verse does.
    if (verseOf(first) === from && first.slice(8, 11) === "001" && align.texts.has(from)) {
      const list = out.get(from) ?? []
      if (!list.length) list.push({ at: 0, level })
      out.set(from, list)
      continue
    }
    for (let verse = from; verse <= to; verse++) {
      const text = align.texts.get(verse)
      if (text == null) continue
      const links = linksOf(verse)
      const pos = [...links].filter(([id]) => id >= first && id <= last).flatMap(([, p]) => p)
      if (!pos.length) continue
      let at = Math.min(...pos)
      const taken = new Set([...links.values()].flat())
      const offsets = tokenOffsets(text)
      while (at > 0 && !taken.has(at - 1)) {
        const gap = text.slice(offsets[at - 1], offsets[at]).replace(/^[\p{L}\p{M}]+/u, "")
        if (/[^\s]/.test(gap)) break
        at--
      }
      const list = out.get(verse) ?? []
      if (!list.length || at > list[list.length - 1].at) list.push({ at, level })
      out.set(verse, list)
      break
    }
  }
  return out
}

/** A verse's Hebrew words (ids, in the text's order) and the draft's word
 *  positions each is linked to ([] for a word linked to none). */
export function verseWordLinks(
  a: DraftVerseAlignment | undefined,
  keys: string[] | undefined,
  fnKeys: string[] | undefined,
): Map<string, number[]> {
  const m = new Map<string, number[]>()
  for (const id of [...(keys ?? []), ...(fnKeys ?? [])].sort()) m.set(id, [])
  const add = (links: string | undefined, ids: string[] | undefined) => {
    for (const part of (links ?? "").split(" ")) {
      const l = /^(\d+):([\d,-]+)$/.exec(part)
      const id = l && ids?.[Number(l[1])]
      if (!id) continue
      const pos: number[] = []
      for (const r of l[2].split(",")) {
        const [lo, hi = lo] = r.split("-").map(Number)
        for (let i = lo; i <= hi; i++) pos.push(i)
      }
      m.set(id, pos)
    }
  }
  add(a?.compact, keys)
  add(a?.fn, fnKeys)
  return m
}

/** The verses whose text on screen is exactly the one the alignment was
 *  made for (a verse set as poetry is in several parts: joined). */
export function matchingVerses(align: DraftAlignment, shown: Array<{ num: number | null; text: string }>): Set<number> {
  const flat = (t: string) => t.replace(/\s+/g, " ").trim()
  const parts = new Map<number, string[]>()
  for (const v of shown) if (v.num != null) parts.set(v.num, [...(parts.get(v.num) ?? []), v.text])
  const out = new Set<number>()
  for (const [verse, text] of align.texts) {
    const on = parts.get(verse)
    if (on && flat(on.join(" ")) === flat(text)) out.add(verse)
  }
  return out
}

/** A chapter's words linked to the Hebrew, for the verses shown as the
 *  alignment has them: verse → Hebrew word id → positions. Null when the
 *  chapter has no alignment of this text. */
export async function fetchDraftWordLinks(
  d: DraftEdition,
  book: string,
  chapter: number,
  shown: Array<{ num: number | null; text: string }>,
): Promise<Map<number, Map<string, number[]>> | null> {
  const [align, keys, fnKeys] = await Promise.all([
    fetchDraftAlignment(d, book, chapter),
    fetchJson<Record<string, string[]>>(`${KEYS_BASE}/${book}_keys.json`),
    fetchJson<Record<string, string[]>>(`${KEYS_BASE}/${book}_fn_keys.json`),
  ])
  if (!align || !keys || !fnKeys) return null
  const out = new Map<number, Map<string, number[]>>()
  for (const verse of matchingVerses(align, shown)) {
    const ref = `${book} ${chapter}:${verse}`
    out.set(verse, verseWordLinks(align.verses.get(verse), keys[ref], fnKeys[ref]))
  }
  return out.size ? out : null
}

/** A chapter's poetry lines, or null when it has none or they can't be
 *  placed (no alignment for exactly its text). */
export async function fetchDraftPoetry(d: DraftEdition, book: string, chapter: number): Promise<PoetryLayout | null> {
  const file = await fetchJson<{ lines?: PoetryLine[] }>(`${POETRY_BASE}/${book}.json`)
  const ch = String(chapter).padStart(3, "0")
  const lines = (file?.lines ?? []).filter((l, i, all) => {
    // A line with no words of its own goes with the line before.
    const id = l.first ?? all[i - 1]?.first
    return !!id && id.slice(2, 5) === ch
  })
  if (!lines.some((l) => l.first)) return null
  const [align, keys, fnKeys] = await Promise.all([
    fetchDraftAlignment(d, book, chapter),
    fetchJson<Record<string, string[]>>(`${KEYS_BASE}/${book}_keys.json`),
    fetchJson<Record<string, string[]>>(`${KEYS_BASE}/${book}_fn_keys.json`),
  ])
  if (!align || !keys || !fnKeys) return null
  const layout = poetryLayout(lines, chapter, keys, fnKeys, book, align)
  return layout.size ? layout : null
}

const alignCache = new Map<string, Promise<DraftAlignment | null>>()

/** A chapter's alignment, when the draft has one for exactly its text. */
export function fetchDraftAlignment(d: DraftEdition, book: string, chapter: number): Promise<DraftAlignment | null> {
  const url = draftChapterUrl(d, book, chapter)
  let p = alignCache.get(url)
  if (!p) {
    p = Promise.all([fetchText(url), fetchText(url.replace(/\.md$/, ".align"))])
      .then(([md, align]) => (md && align ? parseDraftAlignment(md, align) : null))
      .catch(() => null)
    alignCache.set(url, p)
  }
  return p
}
