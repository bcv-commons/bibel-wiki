/**
 * A chapter sung (whoever sings it: ../bw/sung.ts), played through the app's one audio
 * engine (stores/audio-store.ts) like the reader's own audio: it carries on
 * when the visitor turns the page, and stops at the end of the chapter.
 */
import { atom } from "nanostores"
import {
  $audioFailed,
  $audioKind,
  $audioPlayState,
  $audioPosition,
  $playerVisible,
  failPlayback,
  playContinuous,
  setAudioUrlRefresher,
  setContinuousHandlers,
  unlockAudio,
} from "../../stores/audio-store"
import { sungChoice, type SungChoice, type SungEdition } from "../bw/singing-bible"
import { SUNG_SOURCES, type SungSource } from "../bw/sung"
import { biblePath } from "./bible-url"

export type SungChapter = SungChoice & { source: SungSource["id"]; iso: string; book: string; chapter: number }

/** The song that is loaded (playing or paused), or null. */
export const $sungPlaying = atom<SungChapter | null>(null)
/** The song that could not be played, until something else is. */
export const $sungFailed = atom<SungChapter | null>(null)

$playerVisible.subscribe((visible) => {
  if (!visible) $sungPlaying.set(null)
})
$audioKind.subscribe((kind) => {
  if (kind !== "sung") $sungPlaying.set(null)
})
$audioFailed.subscribe((id) => {
  if (id == null || id !== last?.id) $sungFailed.set(null)
  else $sungFailed.set(last.song)
})

/** The song last started, by its engine id. */
let last: { id: string; song: SungChapter } | null = null

/** A song that hasn't begun after this long is given up. (Bible Hub's server
 *  has taken over 20 seconds.) */
const START_WITHIN_MS = 60_000
let startTimer: ReturnType<typeof setTimeout> | undefined
$audioPosition.subscribe(({ time }) => {
  if (time > 0) clearTimeout(startTimer)
})
$audioPlayState.subscribe((state) => {
  if (state === "idle") clearTimeout(startTimer)
})

export const sameSong = (a: SungChapter | null, b: SungChapter | null) =>
  !!a && !!b && a.source === b.source && a.iso === b.iso && a.book === b.book && a.chapter === b.chapter && a.style === b.style && a.voice === b.voice

/** Play a chapter's song, from `at` seconds (default: its start, with the
 *  music before verse 1). Call it directly from a tap.
 *  `title`: the chapter's name in the reader's language. */
export function playSung(song: SungChapter, title: string, at?: number) {
  const source = SUNG_SOURCES.find((s) => s.id === song.source)
  const url = source?.audioUrl(song.iso, song.book, song.chapter, song)
  if (!source || !url) return
  // One thing at a time: the reader's own videos stop.
  document.querySelectorAll<HTMLVideoElement>("#reader-root video").forEach((v) => v.pause())
  setContinuousHandlers(null)
  setAudioUrlRefresher(null)
  unlockAudio()
  // (Style and voice are in the id: another recording is another file.)
  const id = `sung:${song.source}:${song.iso}:${song.voice}:${song.style}`
  last = { id, song }
  playContinuous({
    kind: "sung",
    distinctId: id,
    bookCode: song.book,
    chapter: song.chapter,
    bookName: source.name,
    title: `${title} · ${source.name}`,
    imageUrl: source.picture,
    audioUrl: url,
    at,
    href: biblePath(song.iso, { book: song.book, chapter: song.chapter }),
  })
  $sungPlaying.set(song)
  clearTimeout(startTimer)
  startTimer = setTimeout(() => {
    if (sameSong($sungPlaying.get(), song) && $audioPlayState.get() !== "idle") failPlayback()
  }, START_WITHIN_MS)
}

// ---- The visitor's style and voice, per language ----

const key = (iso: string) => `bw-sung-${iso}`

export function savedChoice(iso: string, e: SungEdition): SungChoice {
  try {
    return sungChoice(e, JSON.parse(localStorage.getItem(key(iso)) ?? "null"))
  } catch {
    return sungChoice(e)
  }
}

export function saveChoice(iso: string, c: SungChoice) {
  try {
    localStorage.setItem(key(iso), JSON.stringify(c))
  } catch {
    /* private mode */
  }
}

// ---- Which player the visitor chose ----

const SOURCE_KEY = "bw-sung-source"

export function savedSource(): string | null {
  try {
    return localStorage.getItem(SOURCE_KEY)
  } catch {
    return null
  }
}

export function saveSource(id: SungSource["id"]) {
  try {
    localStorage.setItem(SOURCE_KEY, id)
  } catch {
    /* private mode */
  }
}
