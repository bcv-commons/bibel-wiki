/**
 * Which story tells a Bible chapter, for the reader's "listen to this as a
 * story with pictures" icon. Built when the site is built, from the story
 * templates' own `[[ref:JHN 3:16]]` markers (chapter-stories.json.ts), and
 * fetched once by the reader.
 */
import { isTemplateAllowed } from "../data/site-resolve"

/** Chapter key "JHN 3" → the stories telling it, as
 *  `<template>/<category>/<story>/`, best first, one per template. */
export type ChapterStoryIndex = Record<string, string[]>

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
 * Pure: chapter key → story paths, one per template: in each template the
 * story citing the chapter most often (ties: the first). Templates in the
 * given order (the default's first); the reader shows the first one the
 * address allows (config/sites.toml).
 */
export function buildChapterStoryIndex(templateOrder: string[], stories: StorySource[]): ChapterStoryIndex {
  const best = new Map<string, Map<string, { count: number; path: string }>>()
  for (const s of stories) {
    if (!templateOrder.includes(s.template)) continue
    for (const [key, count] of chapterCounts(s.markdown)) {
      const perTemplate = best.get(key) ?? new Map()
      best.set(key, perTemplate)
      const cur = perTemplate.get(s.template)
      if (!cur || count > cur.count) {
        perTemplate.set(s.template, { count, path: `${s.template}/${s.category}/${s.story}/` })
      }
    }
  }
  return Object.fromEntries(
    [...best]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, perTemplate]) => [
        key,
        templateOrder.filter((t) => perTemplate.has(t)).map((t) => perTemplate.get(t)!.path),
      ]),
  )
}

let indexPromise: Promise<ChapterStoryIndex> | null = null

/** The built index (/chapter-stories.json), once per session. */
export function loadChapterStoryIndex(): Promise<ChapterStoryIndex> {
  indexPromise ??= fetch("/chapter-stories.json")
    .then((r) => (r.ok ? (r.json() as Promise<ChapterStoryIndex>) : {}))
    .catch(() => ({}))
  return indexPromise
}

/** The story address for a chapter in a language, from the templates
 *  `allowed` (all when null), or null. */
export function chapterStoryPath(
  index: ChapterStoryIndex,
  iso: string,
  bookCode: string,
  chapter: number,
  allowed: string[] | null = null,
): string | null {
  const paths = index[`${bookCode.toUpperCase()} ${chapter}`] ?? []
  const path = paths.find((p) => !allowed || isTemplateAllowed(allowed, p.split("/")[0]))
  return path ? `/${iso}/${path}` : null
}
