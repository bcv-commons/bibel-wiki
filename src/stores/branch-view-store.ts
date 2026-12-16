import { atom } from "nanostores"
import { isReaderPath, parseBiblePath } from "../lib/reader/bible-url"

// Which top-level view the right pane shows
export type ActivePane = "bible" | "story" | "search"

export interface PaneState {
  pane: ActivePane
}

const LAST_TAB_KEY = "bw-last-tab"

/** The pane a page opens on. A chapter address (/eng/b/gen/2) is the Bible.
 *  Otherwise the tab the visitor last chose (Bible or Stories), Bible when
 *  none; Simple mode (template-locked subdomains) has only stories. */
function defaultPane(): PaneState {
  if (typeof window === "undefined") return { pane: "bible" }
  if (/^\/[a-z]{3}(?:-[a-z0-9]+)*\/b(\/|$)/i.test(window.location.pathname)) return { pane: "bible" }
  if (isStoriesStep()) return { pane: "story" }
  try {
    if (localStorage.getItem("bw-ui-level") === "1") return { pane: "story" }
    if (localStorage.getItem(LAST_TAB_KEY) === "story") return { pane: "story" }
  } catch {
    // no storage: the default
  }
  return { pane: "bible" }
}

/** Is the browser's current history step one that enterStories() made? */
function isStoriesStep(): boolean {
  return typeof window !== "undefined" && !!window.history.state?.bwStories && !parseBiblePath(window.location.pathname)
}

const STORIES_RETURN_KEY = "bw-stories-return"

export interface StoriesReturn {
  href: string
  label: string
}

/** The chapter a visitor left for Stories (its tab, or the reader's story
 *  icon): Stories' Bible button then reads "← John 3" and goes back to it. Per tab. */
export function rememberStoriesReturn(href: string, label: string) {
  try {
    sessionStorage.setItem(STORIES_RETURN_KEY, JSON.stringify({ href, label }))
  } catch {
    // no storage
  }
}

export function storiesReturn(): StoriesReturn | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(STORIES_RETURN_KEY) ?? "null")
    if (!v || typeof v.href !== "string" || typeof v.label !== "string") return null
    // Another language has been chosen since: not its chapter any more.
    return v.href.split("/")[1] === window.location.pathname.split("/")[1]?.toLowerCase() ? v : null
  } catch {
    return null
  }
}

export function clearStoriesReturn() {
  try {
    sessionStorage.removeItem(STORIES_RETURN_KEY)
  } catch {
    // no storage
  }
}

/** Remember Bible or Stories as the tab to open next time. */
export function rememberTab(tab: "bible" | "story") {
  try {
    localStorage.setItem(LAST_TAB_KEY, tab)
  } catch {
    // no storage
  }
}

export const $activePane = atom<PaneState>(defaultPane())

/** Back to the default pane: called after each page navigation, since this
 *  module (and so the atom) now outlives the page. */
export function resetPane() {
  $activePane.set(defaultPane())
}

function emitPaneChange(state: PaneState) {
  if (typeof window !== "undefined") {
    // First while the page still stands as it was: the reader keeps its place.
    window.dispatchEvent(new CustomEvent("pane-will-change"))
    window.dispatchEvent(new CustomEvent("pane-changed", { detail: state }))
  }
}

// Each Astro island gets its own atom instance. This syncs the local atom
// from the global CustomEvent so all islands stay in step.
export function initPaneListener() {
  if (typeof window === "undefined") return
  window.addEventListener("pane-changed", ((e: CustomEvent<PaneState>) => {
    $activePane.set(e.detail)
  }) as EventListener)
}

export function showBible() {
  rememberTab("bible")
  const s = { pane: "bible" as const }
  $activePane.set(s)
  emitPaneChange(s)
}

export function showStory() {
  rememberTab("story")
  const s = { pane: "story" as const }
  $activePane.set(s)
  emitPaneChange(s)
}

/** Open Stories from the reader as a step of its own in the browser's
 *  history, so that Back (the button, or a phone's swipe) returns to the
 *  chapter. Both are panes of one page: nothing is loaded again. */
export function enterStories() {
  const { pathname, search } = window.location
  if (isReaderPath(pathname) && $activePane.get().pane !== "story") {
    // (index, scrollX, scrollY: what Astro's router keeps in every step.)
    const index = (window.history.state?.index ?? 0) + 1
    window.history.pushState({ index, scrollX: 0, scrollY: 0, bwStories: true }, "", `/${pathname.split("/")[1]}/${search}`)
  }
  showStory()
}

/** Back to the chapter that enterStories() left, as the browser's Back does;
 *  false when this is not such a step. */
export function leaveStories(): boolean {
  if ($activePane.get().pane !== "story" || !isStoriesStep()) return false
  window.history.back()
  return true
}

/** Back and Forward between a chapter and Stories switch the pane of the page
 *  that is already there; any other step is the router's. Called by the
 *  listener in BaseLayout's head, which comes before the router's. */
export function initStoriesHistory() {
  ;(window as { __bwPopstate?: (e: PopStateEvent) => void }).__bwPopstate = (e) => {
    const iso = document.getElementById("reader-mount")?.dataset.iso
    if (!iso || !e.state || !isReaderPath(window.location.pathname, iso)) return
    e.stopImmediatePropagation()
    if (isStoriesStep()) {
      showStory()
      return
    }
    clearStoriesReturn()
    const ref = parseBiblePath(window.location.pathname)
    showBible()
    if (ref) window.dispatchEvent(new CustomEvent("return-to-chapter", { detail: ref }))
  }
}

// Standard-mode "Search" tab — a UI placeholder for now (search is reserved
// for later integration here).
export function showSearch() {
  const s = { pane: "search" as const }
  $activePane.set(s)
  emitPaneChange(s)
}
