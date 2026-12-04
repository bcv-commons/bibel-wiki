import { atom } from "nanostores"

// Which top-level view the right pane shows
export type ActivePane = "bible" | "story" | "search"

export interface PaneState {
  pane: ActivePane
}

// Default landing pane depends on the UI level — Simple has no Bible pane so
// it lands on the stories landing, while Standard/Study land on the Bible
// reader.
function defaultPane(): PaneState {
  if (typeof localStorage !== "undefined") {
    const lvl = localStorage.getItem("bw-ui-level")
    if (lvl === "2" || lvl === "3") return { pane: "bible" }
  }
  return { pane: "story" }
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
  const s = { pane: "bible" as const }
  $activePane.set(s)
  emitPaneChange(s)
}

export function showStory() {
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
