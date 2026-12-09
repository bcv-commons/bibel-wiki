import { atom } from "nanostores"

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
  try {
    if (localStorage.getItem("bw-ui-level") === "1") return { pane: "story" }
    if (localStorage.getItem(LAST_TAB_KEY) === "story") return { pane: "story" }
  } catch {
    // no storage: the default
  }
  return { pane: "bible" }
}

const STORIES_RETURN_KEY = "bw-stories-return"

export interface StoriesReturn {
  href: string
  label: string
}

/** The chapter a visitor left for a story (the reader's story icon): Stories'
 *  Bible button then reads "← John 3" and goes back to it. Per tab. */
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
    return v && typeof v.href === "string" && typeof v.label === "string" ? v : null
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

// Standard-mode "Search" tab — a UI placeholder for now (search is reserved
// for later integration here).
export function showSearch() {
  const s = { pane: "search" as const }
  $activePane.set(s)
  emitPaneChange(s)
}
