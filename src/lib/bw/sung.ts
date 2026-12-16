/**
 * Who sings the Bible: the players a visitor can choose between below a
 * chapter (../reader/SungChapter.svelte). Each has its own switch, its own
 * card and its own recordings; the first that has the chapter is the default.
 */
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

export interface SungSource {
  id: "singing" | "musical"
  name: string
  /** Whose page the card links to. */
  site: string
  enabled: boolean
  mark: string
  /** Their logo, where they let us show it; else the site's name in words. */
  logo?: string
  /** For the mini player and the lock screen. */
  picture: string | null
  options(iso: string, book: string, chapter: number): SungEdition | null
  audioUrl(iso: string, book: string, chapter: number, choice: SungChoice): string | null
  pageUrl(iso: string, book: string, chapter: number, choice: SungChoice): string | null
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
]

/** The players that have this chapter and are switched on. */
export function sungSources(iso: string, book: string, chapter: number, preview = sungPreview()): SungSource[] {
  return SUNG_SOURCES.filter((s) => (preview || s.enabled) && s.options(iso, book, chapter))
}
