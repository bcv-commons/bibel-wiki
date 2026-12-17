/**
 * Search + tiered sectioning for the language picker.
 *
 * The match itself (native name + English name + code, accents ignored) is
 * language-match.ts.
 *
 * Empty query → tiered sections (this region / Recent / Suggested / .pkf /
 * Popular / All).
 * Non-empty query → a single ranked flat list.
 */

import { useEffect, useMemo, useState } from "react"
import { currentLanguages } from "../data/site-resolve"
import { loadSuggestions } from "./suggested-languages"
import { useStore } from "@nanostores/react"
import { buildPickerLanguages, type PickerLanguage } from "./language-list"
import { searchLanguages } from "./language-match"
import { PICKER_POPULAR_LANGUAGES } from "./popular-languages"
import { $activeRegion } from "../../stores/region-store"
import { regionConfigByCode, type Localized } from "../data/region-config"

const RECENT_KEY = "bibel-wiki-recent-langs"
const MAX_RECENTS = 5
const POPULAR_SET = new Set<string>(PICKER_POPULAR_LANGUAGES)

export interface LanguageSection {
  id: "recent" | "region" | "suggested" | "pkf" | "popular" | "all"
  items: PickerLanguage[]
}

export interface FilterChip {
  slug: string
  name: Localized
}

export function getRecentLangs(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY)
    return raw ? (JSON.parse(raw) as string[]) : []
  } catch {
    return []
  }
}

export function addRecentLang(code: string) {
  try {
    const recents = [code, ...getRecentLangs().filter((c) => c !== code)]
    localStorage.setItem(RECENT_KEY, JSON.stringify(recents.slice(0, MAX_RECENTS)))
  } catch {
    /* ignore */
  }
}

/** @param exclude a language to leave out of the list */
export function useLanguageSearch(exclude: string | null = null) {
  const [list, setList] = useState<PickerLanguage[]>([])
  const all = useMemo(() => (exclude ? list.filter((l) => l.iso !== exclude) : list), [list, exclude])
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState("")
  const [activeFilter, setActiveFilter] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    buildPickerLanguages().then((list) => {
      if (!alive) return
      // A stories-only address offers only its template's languages.
      const only = currentLanguages()
      setList(only ? list.filter((l) => only.includes(l.iso)) : list)
      setLoading(false)
    })
    return () => {
      alive = false
    }
  }, [])

  // The visitor's browser languages and their country's main languages
  // (suggested-languages.ts).
  const [suggested, setSuggested] = useState<string[]>([])
  useEffect(() => {
    let alive = true
    loadSuggestions().then((s) => {
      if (alive) setSuggested(s.languages.map((l) => l.iso))
    })
    return () => {
      alive = false
    }
  }, [])

  const byIso = useMemo(() => {
    const m = new Map<string, PickerLanguage>()
    for (const l of all) m.set(l.iso, l)
    return m
  }, [all])

  // Active region (from the region-store) → its config, tier label, and the
  // grouping that powers the picker's filter chips.
  const activeRegion = useStore($activeRegion)
  const regionCfg = activeRegion ? regionConfigByCode.get(activeRegion) ?? null : null
  const regionLangSet = useMemo(
    () => new Set(regionCfg?.languages ?? []),
    [regionCfg],
  )
  const filterGrouping = useMemo(
    () => regionCfg?.grouping.find((g) => g.id === (regionCfg.picker?.filterBy ?? "")),
    [regionCfg],
  )
  const filterChips: FilterChip[] = filterGrouping?.group.map((g) => ({ slug: g.slug, name: g.name })) ?? []
  const filterLangSet = useMemo(() => {
    if (!activeFilter || !filterGrouping) return null
    const grp = filterGrouping.group.find((g) => g.slug === activeFilter)
    return grp ? new Set(grp.languages) : null
  }, [activeFilter, filterGrouping])

  // Drop a stale filter if the region (and thus its groupings) changes.
  useEffect(() => { setActiveFilter(null) }, [activeRegion])

  // Non-empty query → single ranked flat list.
  const results = useMemo<PickerLanguage[] | null>(() => {
    if (!query.trim()) return null
    const pool = filterLangSet ? all.filter((l) => filterLangSet.has(l.iso)) : all
    return searchLanguages(pool, query, POPULAR_SET)
  }, [all, query, filterLangSet])

  // Empty query → tiered sections.
  const sections = useMemo<LanguageSection[] | null>(() => {
    if (query.trim() || loading) return null
    const out: LanguageSection[] = []

    // A family filter restricts everything to that group (within the region).
    if (filterLangSet) {
      const filtered = all.filter((l) => filterLangSet.has(l.iso))
      out.push({ id: "region", items: filtered })
      return out
    }

    const recents = getRecentLangs()
      .map((c) => byIso.get(c))
      .filter((l): l is PickerLanguage => !!l)
    // This region's languages (when a region is active).
    if (regionLangSet.size) {
      const region = all.filter((l) => regionLangSet.has(l.iso))
      if (region.length) out.push({ id: "region", items: region })
    }

    if (recents.length) out.push({ id: "recent", items: recents })

    // Suggested for this visitor, minus what "Recent" already shows.
    const suggestions = suggested
      .map((c) => byIso.get(c))
      .filter((l): l is PickerLanguage => !!l && !recents.includes(l))
    if (suggestions.length) out.push({ id: "suggested", items: suggestions })

    const pkf = all.filter((l) => l.pkf)
    if (pkf.length) out.push({ id: "pkf", items: pkf })

    const popular = all.filter((l) => POPULAR_SET.has(l.iso) && !l.pkf)
    if (popular.length) out.push({ id: "popular", items: popular })

    out.push({ id: "all", items: all })
    return out
  }, [all, byIso, query, loading, regionLangSet, filterLangSet, suggested])

  return {
    query,
    setQuery,
    loading,
    results,
    sections,
    total: all.length,
    // Region context for the picker UI:
    regionTierLabel: regionCfg?.picker?.tierLabel ?? null,
    filterChips,
    activeFilter,
    setActiveFilter,
  }
}
