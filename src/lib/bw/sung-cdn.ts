/**
 * Sung editions on our own CDN, one song per chapter, with verse times.
 * Which chapters there are is read from each edition's own list while the
 * app runs: new ones show up without a change here, and a chapter not in the
 * list has no song (verse times may be online for it, of an old recording).
 *
 *   chapters  audio/<iso>/<edition>/manifest.json   {"books":{"JHN":[1,2,…]}}
 *   audio     audio/<iso>/<edition>/<BOOK>/<BOOK>_<NNN>.mp3
 *   times     align/<canon>/<iso>/<edition>/<BOOK>/<BOOK>_<NNN>_<fileset>_timing.json
 */
import { atom } from "nanostores"
import { timingFromStarts, type ChapterTiming } from "./audio-timing"
import { getTestament } from "./bible-utils"
import { pkfUrl } from "./pkf-url"
import type { SungEdition } from "./singing-bible"

export interface CdnSungEdition {
  iso: string
  id: string
  /** The id its verse times are filed under. */
  fileset: string
  name: string
  /** The text that is sung. */
  edition: string
}

/** Finnish: John, AI-made music and singing, CC0 1.0. */
export const FIN38_MUS: CdnSungEdition = {
  iso: "fin",
  id: "FIN38_MUS",
  fileset: "FIN38_MUSN1DA",
  name: "Johanneksen evankeliumi laulettuna (1938)",
  edition: "Raamattu 1938",
}

const EDITIONS = [FIN38_MUS]

type Books = Record<string, number[]>

/** Chapters per edition id, as far as their lists have loaded. */
export const $sungChapters = atom<Record<string, Books>>({})

const asked = new Set<string>()

/** Load the chapter lists of a language's sung editions, once per visit (a
 *  list that could not be had is asked for again the next time). */
export async function loadSungChapters(iso: string): Promise<void> {
  await Promise.all(
    EDITIONS.filter((e) => e.iso === iso && !asked.has(e.id)).map(async (e) => {
      asked.add(e.id)
      try {
        const r = await fetch(pkfUrl(`/audio/${e.iso}/${e.id}/manifest.json`))
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        const { books } = (await r.json()) as { books: Books }
        $sungChapters.set({ ...$sungChapters.get(), [e.id]: books ?? {} })
      } catch {
        asked.delete(e.id)
      }
    }),
  )
}

export function cdnSungOptions(e: CdnSungEdition, iso: string, book: string, chapter: number): SungEdition | null {
  if (iso !== e.iso || !$sungChapters.get()[e.id]?.[book.toUpperCase()]?.includes(chapter)) return null
  return { id: e.id, edition: e.edition, voices: [], styles: [] }
}

const file = (book: string, chapter: number) => {
  const b = book.toUpperCase()
  return `${b}/${b}_${String(chapter).padStart(3, "0")}`
}

export function cdnSungAudioUrl(e: CdnSungEdition, iso: string, book: string, chapter: number): string | null {
  return cdnSungOptions(e, iso, book, chapter) && pkfUrl(`/audio/${e.iso}/${e.id}/${file(book, chapter)}.mp3`)
}

/** `pos`: where each verse starts, from verse 1 on. `omitted`: verses this
 *  text does not have; they only repeat the next one's time. */
export function sungTiming(data: { pos?: number[]; omitted?: number[] }): ChapterTiming | null {
  return timingFromStarts(
    (data.pos ?? [])
      .map((start, i): [string, number] => [String(i + 1), start])
      .filter((_, i) => !data.omitted?.includes(i + 1)),
  )
}

export async function loadCdnSungTiming(
  e: CdnSungEdition,
  iso: string,
  book: string,
  chapter: number,
): Promise<ChapterTiming | null> {
  if (!cdnSungOptions(e, iso, book, chapter)) return null
  try {
    const canon = getTestament(book.toUpperCase())
    const r = await fetch(pkfUrl(`/align/${canon}/${e.iso}/${e.id}/${file(book, chapter)}_${e.fileset}_timing.json`))
    return r.ok ? sungTiming(await r.json()) : null
  } catch {
    return null
  }
}
