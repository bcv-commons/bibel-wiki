import { atom } from "nanostores"
import { currentSite } from "../lib/data/site-resolve"

/**
 * Stories-only addresses (config/sites.toml `stories_only`, e.g.
 * cas.injil.tv, obs.bibel.wiki): one template, in Simple mode. BaseLayout's
 * head script sets `data-template-lock` before first paint; this store is
 * the same answer for the islands (LanguageButton keeps language changes
 * inside the template, NavigationGridIsland drops its way out).
 */
export const $lockedTemplate = atom<string | null>(null)

export function resolveLockedTemplate(): string | null {
  const site = currentSite()
  return site?.storiesOnly ? site.templates[0] : null
}

export function initTemplateLock() {
  if (typeof window === "undefined") return
  const name = resolveLockedTemplate()
  $lockedTemplate.set(name)
  if (typeof document !== "undefined") {
    if (name) document.documentElement.dataset.templateLock = name
    else delete document.documentElement.dataset.templateLock
  }
}

// Resolve once on module load (client only), like region-store.ts.
if (typeof window !== "undefined") initTemplateLock()
