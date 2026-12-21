/**
 * Who sings the Bible: the players a visitor can choose between below a
 * chapter (../reader/SungChapter.svelte). Each has its own switch, its own
 * card and its own recordings; the first that has the chapter is the default.
 */
import type { ChapterTiming } from "./audio-timing"
import { MUSICAL_BIBLE_ENABLED, musicalAudioUrl, musicalOptions, musicalPageUrl } from "./musical-bible"
import { FIN38_MUS, cdnSungAudioUrl, cdnSungOptions, loadCdnSungTiming, loadSungChapters } from "./sung-cdn"

const PREVIEW_KEY = "bw-sung-preview"

/** A visit that opened a page with `?sung=1`: shows every player. */
export function sungPreview(): boolean {
  if (typeof window === "undefined") return false
  try {
    if (new URLSearchParams(window.location.search).get("sung") === "1") sessionStorage.setItem(PREVIEW_KEY, "1")
    return sessionStorage.getItem(PREVIEW_KEY) === "1"
  } catch {
    return false
  }
}

export interface SungEdition {
  id: string
  /** The text that is sung: not always the one on screen. */
  edition: string
}

export interface SungSource {
  id: "musical" | "FIN38_MUS"
  name: string
  /** Whose page the card links to, when there is one. */
  site?: string
  /** Music and singing made by AI: the card says so. */
  ai?: boolean
  /** The same, in the language that is sung: for that language's own address. */
  aiNote?: string
  enabled: boolean
  mark: string
  /** For the mini player and the lock screen. */
  picture: string | null
  options(iso: string, book: string, chapter: number): SungEdition | null
  audioUrl(iso: string, book: string, chapter: number): string | null
  pageUrl(iso: string, book: string, chapter: number): string | null
  /** Where each verse is in the song, for the sources that have it. */
  timing?(iso: string, book: string, chapter: number): Promise<ChapterTiming | null>
}

export const SUNG_SOURCES: SungSource[] = [
  {
    id: "musical",
    name: "Musical Bible",
    site: "Bible Hub",
    enabled: MUSICAL_BIBLE_ENABLED,
    mark: "/img/musical-bible.svg",
    picture: null,
    options: musicalOptions,
    audioUrl: musicalAudioUrl,
    pageUrl: musicalPageUrl,
  },
  {
    id: "FIN38_MUS",
    name: FIN38_MUS.name,
    ai: true,
    aiNote: "Laulut on tehty tekoälyn avulla.",
    enabled: true,
    mark: "/img/sung.svg",
    picture: null,
    options: (...chapter) => cdnSungOptions(FIN38_MUS, ...chapter),
    audioUrl: (iso, book, chapter) => cdnSungAudioUrl(FIN38_MUS, iso, book, chapter),
    pageUrl: () => null,
    timing: (...chapter) => loadCdnSungTiming(FIN38_MUS, ...chapter),
  },
]

/** The players that have this chapter and are switched on. */
export function sungSources(iso: string, book: string, chapter: number, preview = sungPreview()): SungSource[] {
  return SUNG_SOURCES.filter((s) => (preview || s.enabled) && s.options(iso, book, chapter))
}

/** A chapter's song with its verse times, for the stories of an address
 *  that sings (config/sites.toml `sung`): from the players every visitor
 *  gets, the first that knows where the verses are. */
export async function sungChapter(
  iso: string,
  book: string,
  chapter: number,
): Promise<{ source: SungSource; url: string; timing: ChapterTiming } | null> {
  await loadSungChapters(iso)
  for (const source of sungSources(iso, book, chapter, false)) {
    const url = source.audioUrl(iso, book, chapter)
    const timing = url && (await source.timing?.(iso, book, chapter))
    if (url && timing) return { source, url, timing }
  }
  return null
}
