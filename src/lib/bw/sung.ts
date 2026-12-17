/**
 * Who sings the Bible: the players a visitor can choose between below a
 * chapter (../reader/SungChapter.svelte). Each has its own switch, its own
 * card and its own recordings; the first that has the chapter is the default.
 */
import type { ChapterTiming } from "./audio-timing"
import { MUSICAL_BIBLE_ENABLED, musicalAudioUrl, musicalOptions, musicalPageUrl } from "./musical-bible"
import {
  SINGING_BIBLE_ENABLED,
  singingBibleUrl,
  sungAudioUrl,
  sungOptions,
  sungPreview,
  type SungChoice,
  type SungEdition,
} from "./singing-bible"
import { FIN38_MUS, cdnSungAudioUrl, cdnSungOptions, loadCdnSungTiming } from "./sung-cdn"

export interface SungSource {
  id: "singing" | "musical" | "FIN38_MUS"
  name: string
  /** Whose page the card links to, when there is one. */
  site?: string
  /** Music and singing made by AI: the card says so. */
  ai?: boolean
  enabled: boolean
  mark: string
  /** Their logo, where they let us show it; else the site's name in words. */
  logo?: string
  /** For the mini player and the lock screen. */
  picture: string | null
  options(iso: string, book: string, chapter: number): SungEdition | null
  audioUrl(iso: string, book: string, chapter: number, choice: SungChoice): string | null
  pageUrl(iso: string, book: string, chapter: number, choice: SungChoice): string | null
  /** Where each verse is in the song, for the sources that have it. */
  timing?(iso: string, book: string, chapter: number): Promise<ChapterTiming | null>
}

export const SUNG_SOURCES: SungSource[] = [
  {
    id: "singing",
    name: "TheSinging.Bible",
    site: "TheSinging.Bible",
    enabled: SINGING_BIBLE_ENABLED,
    mark: "/img/thesinging-bible/icon.svg",
    logo: "/img/thesinging-bible/logo-tm.svg",
    picture: "/img/thesinging-bible/apple-touch-icon.png",
    options: sungOptions,
    audioUrl: sungAudioUrl,
    pageUrl: singingBibleUrl,
  },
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
