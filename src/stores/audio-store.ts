import { atom, computed } from "nanostores"

// ---- Types ----

export interface VerseEntry {
  verseStart: number
  verseEnd: number
  startTime: number
  endTime: number
  audioUrl?: string | null
  /** Visual section index — multiple entries can share the same sectionIndex */
  sectionIndex?: number
  /** Book code for this entry (e.g. "GEN") — needed for multi-book stories */
  bookCode?: string
  /** Chapter number for this entry — needed for multi-book stories */
  chapter?: number
  /** Resolved image URL from the section's markdown */
  imageUrl?: string | null
}

export type AudioPlayState = "idle" | "playing_primary" | "playing_secondary"

/** Information about what chapter the audio is playing */
export interface AudioContext {
  distinctId: string
  bookCode: string
  chapter: number
  bookName: string
}

export interface PausedState {
  verseIdx: number
  wasSecondary: boolean
}

// ---- Atoms ----

export const $audioPlayState = atom<AudioPlayState>("idle")
export const $audioContext = atom<AudioContext | null>(null)
export const $currentVerseIdx = atom<number>(0)
export const $currentVerseEntries = atom<VerseEntry[]>([])
export const $secondaryVerseEntries = atom<VerseEntry[]>([])
export const $cachedAudioUrl = atom<string | null>(null)
export const $cachedSecondaryAudioUrl = atom<string | null>(null)
export const $pausedState = atom<PausedState | null>(null)
export const $audioUnlocked = atom<boolean>(false)
export const $playerVisible = atom<boolean>(false)
export const $playerCardInfo = atom<{ title: string; imageUrl: string | null }>({
  title: "\u2014",
  imageUrl: null,
})
export const $focusMode = atom<boolean>(false)
/** Identifies the story that audio is playing for */
export const $audioPageStory = atom<string>("")
/** Address of the page that story is on (path and query), so the mini
 *  player can lead back to it from another page. */
export const $audioPageHref = atom<string>("")
/** Record that audio is about to play for this story, on the page now open. */
export function markAudioPage(storyKey: string) {
  $audioPageStory.set(storyKey)
  if (typeof window !== "undefined") $audioPageHref.set(window.location.pathname + window.location.search)
}
/** What started the audio: a story page (sections, focus panel), the Bible
 *  reader (whole chapters, played from start to end), or a chapter sung
 *  (TheSinging.Bible, lib/reader/singing-audio.ts). */
export const $audioKind = atom<"story" | "reader" | "sung">("story")
/** The `distinctId` of whole-chapter audio that could not be played; cleared
 *  when something plays again. */
export const $audioFailed = atom<string | null>(null)
/** Position in the file now loaded, for a scrub bar. */
export const $audioPosition = atom<{ time: number; duration: number }>({ time: 0, duration: 0 })
/** Playback speed (1 = normal). */
export const $playbackRate = atom<number>(1)
/** Transient toast message shown when audio cannot play */
export const $audioToast = atom<string>("")

// ---- Derived stores ----

export const $isPlaying = computed($audioPlayState, (s) => s !== "idle")

// ---- Audio element singletons ----

let primaryAudio: HTMLAudioElement | null = null
let secondaryAudio: HTMLAudioElement | null = null
let primaryAudioSrc = ""
let secondaryAudioSrc = ""
// Latest requested seek target + pending "canplay" handler, per element —
// see seekAndPlay's comment for why these need to be tracked outside the
// per-call closure.
let primarySeekTarget = 0
let secondarySeekTarget = 0
let primaryCanPlayHandler: (() => void) | null = null
let secondaryCanPlayHandler: (() => void) | null = null

export function getAudioElements() {
  if (!primaryAudio) {
    primaryAudio = new Audio()
    secondaryAudio = new Audio()
    primaryAudio.addEventListener("error", () => {
      console.warn("Audio error (primary):", primaryAudio?.error?.message || "unknown")
      // Signed audio URLs expire: ask for a new one and carry on from the same
      // moment, before giving up.
      if ($audioPlayState.get() === "playing_primary") recoverPrimary()
      else if ($audioPlayState.get() !== "idle") stopAll()
    })
    secondaryAudio!.addEventListener("error", () => {
      console.warn("Audio error (secondary):", secondaryAudio?.error?.message || "unknown")
      if ($audioPlayState.get() !== "idle") stopAll()
    })
    primaryAudio.addEventListener("timeupdate", onPrimaryTimeUpdate)
    for (const ev of ["timeupdate", "durationchange", "seeked", "emptied"]) {
      primaryAudio.addEventListener(ev, syncPosition)
    }
    // Some iPhone versions go back to normal speed when a new file loads or
    // playback starts again: set the chosen speed each time.
    for (const el of [primaryAudio, secondaryAudio!]) {
      for (const ev of ["loadedmetadata", "play"]) el.addEventListener(ev, () => applyRate(el))
    }
    primaryAudio.addEventListener("ended", onPrimaryEnded)
    secondaryAudio!.addEventListener("timeupdate", onSecondaryTimeUpdate)
    secondaryAudio!.addEventListener("ended", onSecondaryEnded)
    // Pauses and resumes that did not come from this app's own buttons: the
    // lock screen, headphones, a phone call, another app taking the audio.
    primaryAudio.addEventListener("pause", () => onElementPause(true))
    secondaryAudio!.addEventListener("pause", () => onElementPause(false))
    primaryAudio.addEventListener("play", () => onElementPlay(true))
    secondaryAudio!.addEventListener("play", () => onElementPlay(false))
    initMediaSession()
  }
  return { primaryAudio: primaryAudio!, secondaryAudio: secondaryAudio! }
}


// ---- Position, seeking and speed ----

function syncPosition() {
  if (!primaryAudio) return
  const d = primaryAudio.duration
  $audioPosition.set({ time: primaryAudio.currentTime || 0, duration: Number.isFinite(d) ? d : 0 })
}

function applyRate(el: HTMLAudioElement) {
  const rate = $playbackRate.get()
  if (el.playbackRate !== rate) el.playbackRate = rate
}

const RATE_KEY = "bw-audio-rate"
export const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2] as const

/** The element's own speed setting, which keeps the pitch. Section ends are
 *  found from the position in the file, which the speed does not change. */
export function setPlaybackRate(rate: number) {
  $playbackRate.set(rate)
  try {
    localStorage.setItem(RATE_KEY, String(rate))
  } catch {}
  if (primaryAudio) applyRate(primaryAudio)
  if (secondaryAudio) applyRate(secondaryAudio)
}

/** The next speed in the list after the current one, wrapping around. */
export function nextPlaybackRate(rate: number): number {
  const i = PLAYBACK_RATES.findIndex((r) => r === rate)
  return PLAYBACK_RATES[(i + 1) % PLAYBACK_RATES.length]
}

if (typeof window !== "undefined") {
  try {
    const saved = Number(localStorage.getItem(RATE_KEY))
    if ((PLAYBACK_RATES as readonly number[]).includes(saved)) $playbackRate.set(saved)
  } catch {}
}

/** Where a seek may land in a file of this length (unknown length: anywhere
 *  from 0). */
export function clampSeek(time: number, duration: number): number {
  const max = Number.isFinite(duration) && duration > 0 ? duration : Infinity
  return Math.max(0, Math.min(max, time))
}

/** Move within the file now loaded. Only for whole-chapter playback (the
 *  reader): story sections are entered through playVerse(). */
export function seekTo(seconds: number) {
  if (!primaryAudio || !primaryAudioSrc || !continuousMode) return
  const t = clampSeek(seconds, primaryAudio.duration)
  primaryAudio.currentTime = t
  primaryLastTime = t
  syncPosition()
}

export function skipBy(seconds: number) {
  if (primaryAudio) seekTo(primaryAudio.currentTime + seconds)
}

// ---- Whole-chapter playback (the Bible reader) ----

/** True while the queue is one whole file played from start to end, with no
 *  section ends to stop at. */
let continuousMode = false
let onQueueEnd: (() => void) | null = null
let trackSkipper: ((dir: 1 | -1) => void) | null = null

/** Called when a whole-chapter file has played to its end (instead of
 *  stopping), and for the lock screen's previous/next. Both are cleared when
 *  a story takes the audio. */
export function setContinuousHandlers(handlers: { onEnd: () => void; onSkip: (dir: 1 | -1) => void } | null) {
  onQueueEnd = handlers?.onEnd ?? null
  trackSkipper = handlers?.onSkip ?? null
}

/** Play one chapter's audio file from `at` seconds (default: the start) to
 *  its end, through the same elements stories use. `href` is the address
 *  that shows this chapter. Call it directly from a tap. */
export function playContinuous(params: {
  distinctId: string
  bookCode: string
  chapter: number
  bookName: string
  audioUrl: string
  href: string
  at?: number
  kind?: "reader" | "sung"
  /** For the mini player and the lock screen; else book and chapter. */
  title?: string
  imageUrl?: string | null
}) {
  const handlers = { onEnd: onQueueEnd, onSkip: trackSkipper }
  setAudioForChapter({
    distinctId: params.distinctId,
    bookCode: params.bookCode,
    chapter: params.chapter,
    bookName: params.bookName,
    audioUrl: params.audioUrl,
    verseEntries: [
      { verseStart: 0, verseEnd: 0, startTime: 0, endTime: 0, audioUrl: params.audioUrl, bookCode: params.bookCode, chapter: params.chapter },
    ],
  })
  continuousMode = true
  onQueueEnd = handlers.onEnd
  trackSkipper = handlers.onSkip
  $audioKind.set(params.kind ?? "reader")
  $audioFailed.set(null)
  $audioPageStory.set("")
  $audioPageHref.set(params.href)

  const { primaryAudio: pa } = getAudioElements()
  $currentVerseIdx.set(0)
  $audioPlayState.set("playing_primary")
  $pausedState.set(null)
  $focusMode.set(false)
  $playerCardInfo.set({ title: params.title ?? `${params.bookName} ${params.chapter}`, imageUrl: params.imageUrl ?? null })
  $playerVisible.set(true)
  const at = params.at ?? 0
  primaryLastTime = at
  seekAndPlay(pa, primaryAudioSrc, params.audioUrl, at, (s) => {
    primaryAudioSrc = s
  }, true)
}

/** A video is taking over the player: silence the audio elements and end
 *  whole-chapter playback, so the two never sound together. */
export function releaseAudioForVideo() {
  primaryAudio?.pause()
  secondaryAudio?.pause()
  continuousMode = false
  onQueueEnd = null
  trackSkipper = null
  $audioKind.set("story")
}

// ---- Pauses and resumes from outside the app ----

/** The element was paused, but not by pausePlayback()/stopAll() (those set
 *  the state to idle before this event arrives): mirror it, so the buttons
 *  show "paused" and a tap resumes. */
function onElementPause(isPrimary: boolean) {
  const el = isPrimary ? primaryAudio : secondaryAudio
  // The end of the file pauses too (`ended` handles that), and so does an error.
  if (!el || el.ended || el.error || recovering) return
  // A new file is loading for this element: not a pause.
  if (isPrimary ? primaryCanPlayHandler : secondaryCanPlayHandler) return
  if ($audioPlayState.get() !== (isPrimary ? "playing_primary" : "playing_secondary")) return
  $pausedState.set({ verseIdx: $currentVerseIdx.get(), wasSecondary: !isPrimary })
  $audioPlayState.set("idle")
}

/** The element started again while the app thought it was paused (the lock
 *  screen's own play button, or the system resuming after a call). */
function onElementPlay(isPrimary: boolean) {
  if ($audioPlayState.get() !== "idle") return
  const paused = $pausedState.get()
  if (!paused || paused.wasSecondary === isPrimary) return
  $currentVerseIdx.set(paused.verseIdx)
  $audioPlayState.set(isPrimary ? "playing_primary" : "playing_secondary")
  $pausedState.set(null)
}

// ---- Recovery from a failed audio file (expired URL, dropped connection) ----

/** Given the entry that was playing, returns a fresh URL for its audio (or
 *  null when there is none to get). Set by whoever resolved the URLs. */
export type AudioUrlRefresher = (entry: VerseEntry) => Promise<string | null>
let urlRefresher: AudioUrlRefresher | null = null
export function setAudioUrlRefresher(fn: AudioUrlRefresher | null) {
  urlRefresher = fn
}

/** Last position the primary audio really played at: after an error the
 *  element's own currentTime is no longer to be trusted. */
let primaryLastTime = 0
let recovering = false
let lastRecoveryAt = 0
/** No second attempt within this time: the new URL failed too. */
const RECOVERY_MIN_INTERVAL_MS = 15000

/** Give up on the file now loaded, so that playing it again loads it anew. */
export function failPlayback() {
  const id = continuousMode ? ($audioContext.get()?.distinctId ?? null) : null
  primaryAudioSrc = ""
  stopAll()
  $audioFailed.set(id)
}

async function recoverPrimary() {
  if (recovering) return
  const entries = $currentVerseEntries.get()
  const idx = $currentVerseIdx.get()
  const entry = entries[idx]
  const now = Date.now()
  if (!urlRefresher || !entry || now - lastRecoveryAt < RECOVERY_MIN_INTERVAL_MS) {
    failPlayback()
    return
  }
  recovering = true
  lastRecoveryAt = now
  const oldUrl = entry.audioUrl || $cachedAudioUrl.get()
  const resumeAt =
    primaryLastTime >= entry.startTime && (entry.endTime <= entry.startTime || primaryLastTime < entry.endTime)
      ? primaryLastTime
      : entry.startTime
  let fresh: string | null = null
  try {
    fresh = await urlRefresher(entry)
  } catch {
    fresh = null
  }
  recovering = false
  // Stopped, paused or moved to another story while waiting: leave it.
  if ($audioPlayState.get() !== "playing_primary" || $currentVerseEntries.get() !== entries) return
  if (!fresh) {
    failPlayback()
    return
  }
  if (fresh !== oldUrl) {
    $currentVerseEntries.set(
      entries.map((e) => (e.audioUrl && e.audioUrl === oldUrl ? { ...e, audioUrl: fresh } : e)),
    )
    if ($cachedAudioUrl.get() === oldUrl) $cachedAudioUrl.set(fresh)
  }
  // "" as the current source: load the file again even when the URL is the same.
  const { primaryAudio: pa } = getAudioElements()
  seekAndPlay(pa, "", fresh, resumeAt, (src) => {
    primaryAudioSrc = src
  }, true)
}

/** play() failed: recover when the file itself is the problem, not when the
 *  play was only interrupted (a quick pause) or not allowed. */
function onPrimaryPlayRejected(e: unknown) {
  if ($audioPlayState.get() !== "playing_primary") return
  if (primaryAudio?.error || (e as { name?: string } | null)?.name === "NotSupportedError") recoverPrimary()
}

// ---- Lock-screen and headset controls (Media Session) ----

/** Jump to the next (1) or previous (-1) entry that has audio and timing. */
function skipTimedEntry(dir: 1 | -1) {
  const entries = $currentVerseEntries.get()
  const from = $pausedState.get()?.verseIdx ?? $currentVerseIdx.get()
  for (let i = from + dir; i >= 0 && i < entries.length; i += dir) {
    if (entries[i].endTime > entries[i].startTime) {
      playVerse(i)
      return
    }
  }
}

function initMediaSession() {
  if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return
  const ms = navigator.mediaSession
  const on = (action: MediaSessionAction, handler: MediaSessionActionHandler) => {
    try {
      ms.setActionHandler(action, handler)
    } catch {
      // this browser does not know the action
    }
  }
  // Each one does nothing unless this store's audio is what is playing (the
  // video player and the reader have their own).
  on("play", () => {
    if ($pausedState.get()) resumePlayback()
  })
  on("pause", () => {
    if ($audioPlayState.get() !== "idle") pausePlayback()
  })
  on("stop", () => {
    if ($playerVisible.get()) stopAll()
  })
  // With these two set, iPhone shows previous/next on the lock screen
  // instead of its 10-second skip buttons.
  // Stories move section by section, the reader chapter by chapter.
  const skip = (dir: 1 | -1) => {
    if (!$playerVisible.get()) return
    if (continuousMode) trackSkipper?.(dir)
    else skipTimedEntry(dir)
  }
  on("nexttrack", () => skip(1))
  on("previoustrack", () => skip(-1))

  const syncState = () => {
    if (!$playerVisible.get()) return
    ms.playbackState = $audioPlayState.get() !== "idle" ? "playing" : $pausedState.get() ? "paused" : "none"
  }
  $audioPlayState.subscribe(syncState)
  $pausedState.subscribe(syncState)

  const syncMetadata = () => {
    if (!$playerVisible.get() || typeof MediaMetadata === "undefined") return
    const card = $playerCardInfo.get()
    ms.metadata = new MediaMetadata({
      title: card.title,
      album: $audioContext.get()?.bookName ?? "",
      artwork: card.imageUrl ? [{ src: card.imageUrl }] : [],
    })
  }
  $playerCardInfo.subscribe(syncMetadata)
  $playerVisible.subscribe((visible) => {
    if (visible) {
      syncMetadata()
      syncState()
    } else {
      ms.metadata = null
      ms.playbackState = "none"
    }
  })
}

// ---- Internal helpers ----

function seekAndPlay(
  audioEl: HTMLAudioElement,
  currentSrc: string,
  url: string,
  startTime: number,
  setSrc: (s: string) => void,
  isPrimary: boolean,
) {
  // Always record the LATEST requested target first. A produced-audio story
  // is one single, several-MB file shared by every section — clicking a
  // second section before the first click's "canplay" has fired (a real
  // possibility on a slow connection or a fast double-click) used to
  // register a SECOND one-shot listener whose closure captured the FIRST
  // click's startTime; whichever listener fired later would win, often
  // snapping playback back to an earlier section. Tracking the target in
  // a shared variable — read at fire-time, not closed over at call-time —
  // and keeping at most one pending listener per element fixes that: the
  // listener always seeks to whatever was most recently requested.
  if (isPrimary) primarySeekTarget = startTime
  else secondarySeekTarget = startTime

  const debug = typeof window !== "undefined" && window.location.search.includes("audiodebug")

  const applyPendingSeek = () => {
    const target = isPrimary ? primarySeekTarget : secondarySeekTarget
    audioEl.currentTime = target
    applyRate(audioEl)
    if (debug) {
      console.log(`[audiodebug/seek] applying target=${target.toFixed(2)} readyState=${audioEl.readyState} after=${audioEl.currentTime.toFixed(2)}`)
    }
    // Stopped or paused while the file was loading: it stays silent.
    if ($audioPlayState.get() === "idle") return
    audioEl.play().catch(isPrimary ? onPrimaryPlayRejected : () => {})
  }

  if (debug) {
    console.log(`[audiodebug/seek] requested startTime=${startTime.toFixed(2)} currentSrc===url:${currentSrc === url} readyState=${audioEl.readyState}`)
  }

  // readyState >= 1 (HAVE_METADATA) means duration/seekable range are
  // known, so an immediate seek on the current src is reliable — no need
  // to wait for canplay.
  if (currentSrc === url && audioEl.readyState >= 1) {
    applyPendingSeek()
    return
  }

  if (currentSrc !== url) {
    setSrc(url)
    audioEl.src = url
  }

  const pending = isPrimary ? primaryCanPlayHandler : secondaryCanPlayHandler
  if (pending) {
    if (debug) console.log("[audiodebug/seek] canplay listener already pending — target updated, waiting")
    return
  }

  const handler = () => {
    audioEl.removeEventListener("canplay", handler)
    if (isPrimary) primaryCanPlayHandler = null
    else secondaryCanPlayHandler = null
    applyPendingSeek()
  }
  if (isPrimary) primaryCanPlayHandler = handler
  else secondaryCanPlayHandler = handler
  audioEl.addEventListener("canplay", handler)
}

function updatePlayerCardInfo(idx: number) {
  const entries = $currentVerseEntries.get()
  const ctx = $audioContext.get()
  if (!ctx || !entries[idx]) return

  const entry = entries[idx]
  const chapter = entry.chapter ?? ctx.chapter
  const verseDisplay =
    entry.verseStart === entry.verseEnd
      ? String(entry.verseStart)
      : `${entry.verseStart}-${entry.verseEnd}`

  const title = `${ctx.bookName} ${chapter}:${verseDisplay}`

  // Image from the verse entry (rule 5), keep previous if none (rule 6)
  const imageUrl = entry.imageUrl ?? $playerCardInfo.get().imageUrl

  $playerCardInfo.set({ title, imageUrl })
}

// ---- Timeupdate handlers (boundary detection) ----

function onPrimaryTimeUpdate() {
  if ($audioPlayState.get() !== "playing_primary") return
  const entries = $currentVerseEntries.get()
  if (!entries.length || !primaryAudio) return

  const currentTime = primaryAudio.currentTime
  if (currentTime > 0) primaryLastTime = currentTime
  // A whole chapter: no section ends to watch for; `ended` moves on.
  if (continuousMode) return
  const idx = $currentVerseIdx.get()

  // Find the audio URL for the currently playing entry
  const playingUrl = entries[idx]?.audioUrl || $cachedAudioUrl.get()

  // Find the CONSECUTIVE run of entries sharing the same audio URL AND contiguous timing.
  // Break when URL changes or there's a time gap (e.g., verse 5 → verse 14).
  let groupEnd = idx
  for (let i = idx + 1; i < entries.length; i++) {
    const entryUrl = entries[i].audioUrl || $cachedAudioUrl.get()
    if (entryUrl !== playingUrl) break
    // Check for time gap: previous entry's endTime should match this entry's startTime
    const prevEntry = entries[i - 1]
    if (prevEntry.endTime > prevEntry.startTime && entries[i].startTime > prevEntry.endTime + 0.5) break
    groupEnd = i
  }

  // Find the last entry in this consecutive group that has actual timing
  let lastTimed: typeof entries[0] | null = null
  let lastTimedIdx = -1
  for (let i = groupEnd; i >= idx; i--) {
    if (entries[i].endTime > entries[i].startTime) {
      lastTimed = entries[i]
      lastTimedIdx = i
      break
    }
  }

  // At end of last timed verse in this consecutive group, advance to next entry
  if (lastTimed && currentTime >= lastTimed.endTime) {
    // Find next entry that has actual timing data (skip no-timing entries)
    let nextIdx = -1
    for (let i = groupEnd + 1; i < entries.length; i++) {
      if (entries[i].endTime > entries[i].startTime) {
        nextIdx = i
        break
      }
    }
    if (nextIdx >= 0) {
      playVerse(nextIdx)
    } else {
      stopAll()
    }
    return
  }

  // Find which entry we're currently in by matching time — only within the consecutive group
  for (let i = groupEnd; i >= idx; i--) {
    const e = entries[i]
    if (e.startTime > 0 && currentTime >= e.startTime) {
      if (i !== idx) {
        $currentVerseIdx.set(i)
        updatePlayerCardInfo(i)
      }
      break
    }
  }
}

function onSecondaryTimeUpdate() {
  if ($audioPlayState.get() !== "playing_secondary") return
  const entries = $secondaryVerseEntries.get()
  const idx = $currentVerseIdx.get()
  const entry = entries[idx]
  if (!entry || !secondaryAudio) return
  if (entry.endTime > entry.startTime && secondaryAudio.currentTime >= entry.endTime) {
    secondaryAudio.pause()
    advanceToNextVerse()
  }
}

function onPrimaryEnded() {
  if ($audioPlayState.get() !== "playing_primary") return
  if (continuousMode) {
    if (onQueueEnd) onQueueEnd()
    else stopAll()
    return
  }
  const entries = $currentVerseEntries.get()
  const idx = $currentVerseIdx.get()

  // Find next entry with a different audio URL (next chapter/file)
  const currentUrl = entries[idx]?.audioUrl
  let nextIdx = -1
  for (let i = idx + 1; i < entries.length; i++) {
    if (entries[i].audioUrl && entries[i].audioUrl !== currentUrl) {
      nextIdx = i
      break
    }
  }

  if (nextIdx >= 0) {
    playVerse(nextIdx)
  } else {
    stopAll()
  }
}

function onSecondaryEnded() {
  if ($audioPlayState.get() !== "playing_secondary") return
  advanceToNextVerse()
}

// ---- Public actions ----

/** `at`: start here (seconds) instead of the entry's start — used to
 *  resume at the same moment when switching from a story's video to its
 *  soundtrack. */
export function playVerse(idx: number, at?: number) {
  const entries = $currentVerseEntries.get()
  const entry = entries[idx]
  const audioUrl = entry?.audioUrl || $cachedAudioUrl.get()
  if (typeof window !== "undefined" && window.location.search.includes("audiodebug")) {
    console.log(`[audiodebug/playVerse] idx=${idx} sectionIndex=${entry?.sectionIndex} startTime=${entry?.startTime} endTime=${entry?.endTime} audioUrl=${audioUrl}`)
  }
  if (idx >= entries.length || !audioUrl) {
    stopAll()
    return
  }

  // Skip entries with no timing data (startTime and endTime both 0)
  if (entry.startTime === 0 && entry.endTime === 0) {
    $audioToast.set("noTimingAvailable")
    return
  }

  const { primaryAudio: pa } = getAudioElements()

  $currentVerseIdx.set(idx)
  $audioPlayState.set("playing_primary")
  $pausedState.set(null)
  $playerVisible.set(true)

  updatePlayerCardInfo(idx)
  primaryLastTime = at ?? entry.startTime

  seekAndPlay(pa, primaryAudioSrc, audioUrl, at ?? entry.startTime, (s) => {
    primaryAudioSrc = s
  }, true)
}

export function playSecondaryForVerse(idx: number) {
  const secondaryUrl = $cachedSecondaryAudioUrl.get()
  const entries = $secondaryVerseEntries.get()
  if (!secondaryUrl || idx >= entries.length) {
    advanceToNextVerse()
    return
  }
  const { secondaryAudio: sa } = getAudioElements()
  const entry = entries[idx]
  $audioPlayState.set("playing_secondary")
  seekAndPlay(sa, secondaryAudioSrc, secondaryUrl, entry.startTime, (s) => {
    secondaryAudioSrc = s
  }, false)
}

export function advanceToNextVerse() {
  const entries = $currentVerseEntries.get()
  // Find next section that has actual timing data (skip no-timing entries)
  let nextIdx = -1
  for (let i = $currentVerseIdx.get() + 1; i < entries.length; i++) {
    if (entries[i].endTime > entries[i].startTime) {
      nextIdx = i
      break
    }
  }
  if (nextIdx < 0) {
    stopAll()
    return
  }
  playVerse(nextIdx)
  // scrollToVerse is handled by the page subscriber
}

/** Position of the primary audio (seconds), or null when there is none. */
export function getPrimaryAudioTime(): number | null {
  return primaryAudio && primaryAudioSrc ? primaryAudio.currentTime : null
}

export function stopAll() {
  const els = getAudioElements()
  els.primaryAudio.pause()
  els.secondaryAudio.pause()
  $audioPlayState.set("idle")
  $pausedState.set(null)
  $focusMode.set(false)
  $playerVisible.set(false)
}

export function pausePlayback() {
  const wasSecondary = $audioPlayState.get() === "playing_secondary"
  $pausedState.set({ verseIdx: $currentVerseIdx.get(), wasSecondary })
  const els = getAudioElements()
  els.primaryAudio.pause()
  els.secondaryAudio.pause()
  $audioPlayState.set("idle")
  // playerVisible stays true when paused
}

export function resumePlayback() {
  const paused = $pausedState.get()
  if (!paused) return
  const els = getAudioElements()
  $currentVerseIdx.set(paused.verseIdx)
  if (paused.wasSecondary && $cachedSecondaryAudioUrl.get()) {
    $audioPlayState.set("playing_secondary")
    els.secondaryAudio.play().catch(() => {})
  } else {
    $audioPlayState.set("playing_primary")
    // A long pause can outlive the audio URL: get a new one and carry on.
    els.primaryAudio.play().catch(onPrimaryPlayRejected)
  }
  $pausedState.set(null)
}

/**
 * Prepare audio context for a new chapter.
 * Called by the page script when entering a verses view.
 * Returns true if same chapter was already playing (state preserved).
 */
export function setAudioForChapter(params: {
  distinctId: string
  bookCode: string
  chapter: number
  bookName: string
  audioUrl: string | null
  verseEntries: VerseEntry[]
  secondaryAudioUrl?: string | null
  secondaryVerseEntries?: VerseEntry[]
}): boolean {
  // A story's queue (the reader sets these again in playContinuous()).
  continuousMode = false
  onQueueEnd = null
  trackSkipper = null
  $audioKind.set("story")

  const currentCtx = $audioContext.get()
  const isSameChapter =
    currentCtx &&
    currentCtx.distinctId === params.distinctId &&
    currentCtx.bookCode === params.bookCode &&
    currentCtx.chapter === params.chapter

  // If audio is playing for a different chapter, stop audio but preserve focus mode
  if (!isSameChapter && $audioPlayState.get() !== "idle") {
    const els = getAudioElements()
    els.primaryAudio.pause()
    els.secondaryAudio.pause()
    $audioPlayState.set("idle")
    $pausedState.set(null)
    $playerVisible.set(false)
  }

  $audioContext.set({
    distinctId: params.distinctId,
    bookCode: params.bookCode,
    chapter: params.chapter,
    bookName: params.bookName,
  })
  $cachedAudioUrl.set(params.audioUrl)
  $currentVerseEntries.set(params.verseEntries)
  $cachedSecondaryAudioUrl.set(params.secondaryAudioUrl ?? null)
  $secondaryVerseEntries.set(params.secondaryVerseEntries ?? [])

  // If returning to the same chapter that was playing/paused, preserve state
  if (isSameChapter && ($audioPlayState.get() !== "idle" || $pausedState.get())) {
    return true
  }

  return false
}

// ---- iOS audio unlock ----

const SILENT_WAV = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA="

export function unlockAudio() {
  if ($audioUnlocked.get()) return
  $audioUnlocked.set(true)

  // Build a proper-length silent WAV (10ms) as a Blob URL.
  // Data URIs that are too short may not register as valid playback on some iOS versions.
  const sr = 44100
  const n = 441
  const buf = new ArrayBuffer(44 + n * 2)
  const v = new DataView(buf)
  const w = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i))
  }
  w(0, "RIFF")
  v.setUint32(4, 36 + n * 2, true)
  w(8, "WAVE")
  w(12, "fmt ")
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, sr, true)
  v.setUint32(28, sr * 2, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  w(36, "data")
  v.setUint32(40, n * 2, true)
  const blob = new Blob([buf], { type: "audio/wav" })
  const url = URL.createObjectURL(blob)

  // Unlock the actual audio elements synchronously within the user gesture.
  // iOS requires play() on the same elements that will be used for playback.
  const { primaryAudio: pa, secondaryAudio: sa } = getAudioElements()
  pa.src = url
  pa.play().then(() => pa.pause()).catch(() => {})
  sa.src = url
  sa.play().then(() => sa.pause()).catch(() => {})

  // Do NOT clear .src — it would race with playVerse if triggered on the same gesture.
  // Revoke the blob URL after a short delay.
  setTimeout(() => URL.revokeObjectURL(url), 500)
}
