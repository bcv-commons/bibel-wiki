/**
 * The Bible reader's audio, played through the app's one audio engine
 * (stores/audio-store.ts): a chapter's file from start to end, then the next
 * chapter. This module, not the Reader component, holds what is playing, so
 * the audio carries on (and moves to the next chapter) after the reader has
 * been left for another page.
 */
import { atom } from "nanostores"
import {
  $audioKind,
  $playerVisible,
  playContinuous,
  setAudioUrlRefresher,
  setContinuousHandlers,
  stopAll,
  unlockAudio,
} from "../../stores/audio-store"
import { resolveChapterAudioUrl } from "../bw/dbt-media"
import { biblePath } from "./bible-url"

export type ReaderBook = { bookCode: string; name: string; chapters: number }
/** An audio file listed in the language's own media manifest. */
export type ReaderAudioItem = { url: string | null; bookCode?: string | null; chapter?: number | null }
export type ReaderChapter = { book: string; chapter: number }

/** The chapter before (-1) or after (1) this one, across book borders;
 *  null at either end of the Bible. */
export function neighbourChapter(books: ReaderBook[], at: ReaderChapter, dir: 1 | -1): ReaderChapter | null {
  const i = books.findIndex((b) => b.bookCode === at.book)
  if (i < 0) return null
  const chapter = at.chapter + dir
  if (chapter >= 1 && chapter <= books[i].chapters) return { book: at.book, chapter }
  const other = books[i + dir]
  if (!other || other.chapters < 1) return null
  return { book: other.bookCode, chapter: dir === 1 ? 1 : other.chapters }
}

/** The chapter whose audio is loaded (playing or paused), or null when the
 *  reader's audio is not what the player holds. */
export const $readerPlaying = atom<(ReaderChapter & { iso: string }) | null>(null)
$playerVisible.subscribe((visible) => {
  if (!visible) $readerPlaying.set(null)
})
$audioKind.subscribe((kind) => {
  if (kind !== "reader") $readerPlaying.set(null)
})

type Session = { iso: string; books: ReaderBook[]; items: ReaderAudioItem[] }
let session: Session | null = null
// The neighbouring chapters' audio addresses, looked up while this one
// plays: at the end of the file (or a lock-screen "next") the next file must
// start at once, without waiting for the network — an iPhone with its screen
// off may not let a page start audio after a wait.
let ahead: Partial<Record<1 | -1, ReaderChapter & { url: string | null }>> = {}
let token = 0

async function resolveUrl(s: Session, book: string, chapter: number): Promise<string | null> {
  const own = s.items.find((a) => a.url && a.bookCode === book && a.chapter === chapter)
  if (own?.url) return own.url
  return (await resolveChapterAudioUrl(s.iso, book, chapter))?.url ?? null
}

function start(book: string, chapter: number, url: string, at?: number) {
  const s = session
  if (!s) return
  const from = $readerPlaying.get()
  setContinuousHandlers({ onEnd: () => go(1, true), onSkip: (dir) => go(dir, false) })
  setAudioUrlRefresher(async (entry) =>
    entry.bookCode && entry.chapter ? resolveUrl(s, entry.bookCode, entry.chapter) : null,
  )
  unlockAudio()
  playContinuous({
    distinctId: `reader:${s.iso}`,
    bookCode: book,
    chapter,
    bookName: s.books.find((b) => b.bookCode === book)?.name ?? book,
    audioUrl: url,
    href: biblePath(s.iso, { book, chapter }),
    at,
  })
  $readerPlaying.set({ iso: s.iso, book, chapter })
  // The reader, if it is on screen and showing `from`, follows along.
  window.dispatchEvent(new CustomEvent("reader-audio-chapter", { detail: { iso: s.iso, book, chapter, from } }))

  const mine = ++token
  ahead = {}
  for (const dir of [1, -1] as const) {
    const n = neighbourChapter(s.books, { book, chapter }, dir)
    if (!n) continue
    resolveUrl(s, n.book, n.chapter)
      .then((u) => {
        if (mine === token) ahead[dir] = { ...n, url: u }
      })
      .catch(() => {})
  }
}

/** Move a chapter on or back. `fromEnd`: the file played to its end, so
 *  when there is nothing to move to, playback is over. */
function go(dir: 1 | -1, fromEnd: boolean) {
  const s = session
  const cur = $readerPlaying.get()
  const n = s && cur ? neighbourChapter(s.books, cur, dir) : null
  if (!s || !n) {
    if (fromEnd) stopAll()
    return
  }
  const ready = ahead[dir]
  if (ready && ready.book === n.book && ready.chapter === n.chapter) {
    if (ready.url) start(n.book, n.chapter, ready.url)
    else if (fromEnd) stopAll() // no recording of that chapter
    return
  }
  const mine = token
  resolveUrl(s, n.book, n.chapter)
    .then((url) => {
      if (mine !== token) return
      if (url) start(n.book, n.chapter, url)
      else if (fromEnd) stopAll()
    })
    .catch(() => {
      if (fromEnd && mine === token) stopAll()
    })
}

/** Play a chapter from the reader. Call it directly from a tap, with the
 *  chapter's audio address already known. */
export function playReaderChapter(o: Session & ReaderChapter & { url: string; at?: number }) {
  session = { iso: o.iso, books: o.books, items: o.items }
  start(o.book, o.chapter, o.url, o.at)
}
