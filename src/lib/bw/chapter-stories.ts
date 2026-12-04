/**
 * Which story tells a Bible chapter, for the reader's "listen to this as a
 * story with pictures" icon. Built when the site is built, from the story
 * templates' own `[[ref:JHN 3:16]]` markers (chapter-stories.json.ts), and
 * fetched once by the reader.
 */

/** `/<iso>/<template>/<category>/<story>/` without the language. */
export type ChapterStoryIndex = Record<string, string>

export interface StorySource {
  template: string
  category: string
  story: string
  markdown: string
}

const REF = /\[\[ref:\s*([1-4A-Z][A-Z0-9]{2})\s+(\d+)(?::[^\]]*)?\]\]/g

/** Verses (markers) per chapter key "JHN 3" in one story's text. */
export function chapterCounts(markdown: string): Map<string, number> {
  const counts = new Map<string, number>()
  for (const m of markdown.matchAll(REF)) {
    const key = `${m[1]} ${Number(m[2])}`
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return counts
}

/**
 * Pure: chapter key → story path. Templates are tried in the given order
 * (the site's own order); within one, the story citing the chapter most
 * often wins (ties: the first).
 */
export function buildChapterStoryIndex(templateOrder: string[], stories: StorySource[]): ChapterStoryIndex {
  const best = new Map<string, { rank: number; count: number; path: string }>()
  for (const s of stories) {
    const rank = templateOrder.indexOf(s.template)
    if (rank < 0) continue
    for (const [key, count] of chapterCounts(s.markdown)) {
      const cur = best.get(key)
      if (!cur || rank < cur.rank || (rank === cur.rank && count > cur.count)) {
        best.set(key, { rank, count, path: `${s.template}/${s.category}/${s.story}/` })
      }
    }
  }
  return Object.fromEntries([...best].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, v.path]))
}

let indexPromise: Promise<ChapterStoryIndex> | null = null

/** The built index (/chapter-stories.json), once per session. */
export function loadChapterStoryIndex(): Promise<ChapterStoryIndex> {
  indexPromise ??= fetch("/chapter-stories.json")
    .then((r) => (r.ok ? (r.json() as Promise<ChapterStoryIndex>) : {}))
    .catch(() => ({}))
  return indexPromise
}

/** The story address for a chapter in a language, or null. */
export function chapterStoryPath(index: ChapterStoryIndex, iso: string, bookCode: string, chapter: number): string | null {
  const path = index[`${bookCode.toUpperCase()} ${chapter}`]
  return path ? `/${iso}/${path}` : null
}
