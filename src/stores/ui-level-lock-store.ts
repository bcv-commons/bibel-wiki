import { atom } from "nanostores"
import type { UILevel } from "./ui-level-store"
import { currentSite } from "../lib/data/site-resolve"

/**
 * Addresses with a forced interface level (config/sites.toml `level`, e.g.
 * pwa.bibel.wiki = 2). BaseLayout's head script sets `data-ui-level-lock`
 * and writes the level to localStorage before first paint (the reader and
 * ui-level-store.ts read it there); this store is the same answer for the
 * islands.
 */
export const $lockedUiLevel = atom<UILevel | null>(null)

export function resolveLockedUiLevel(): UILevel | null {
  return currentSite()?.level ?? null
}

export function initUiLevelLock() {
  if (typeof window === "undefined") return
  const level = resolveLockedUiLevel()
  $lockedUiLevel.set(level)
  if (typeof document !== "undefined") {
    if (level) document.documentElement.dataset.uiLevelLock = String(level)
    else delete document.documentElement.dataset.uiLevelLock
  }
}

// Resolve once on module load (client only), like template-lock-store.ts.
if (typeof window !== "undefined") initUiLevelLock()
