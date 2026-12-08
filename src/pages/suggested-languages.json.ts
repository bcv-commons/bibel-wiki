import table from "../../config/country-languages.json"
import catalogRaw from "../../public/language-names-catalog.json"
import { nameFromCatalog, type LanguageNameCatalog } from "../lib/bw/language-name-catalog"
import { isAvailable } from "../lib/data/regions"
import { regionConfigs } from "../lib/data/region-config"
import { templateFolders, templateLanguages } from "../lib/data/sites-build"
import type { SuggestionData } from "../lib/bw/suggested-languages"

/** Languages shown per country (the browser's own come on top of these). */
const MAX_PER_COUNTRY = 5

/**
 * The data behind the "Suggested" languages (src/lib/bw/suggested-languages.ts):
 * config/country-languages.json limited to the languages this build has,
 * with their names, plus which region page covers which country.
 */
export function GET() {
  const catalog = catalogRaw as unknown as LanguageNameCatalog
  const names: SuggestionData["names"] = {}

  // A language with no Bible text here can still have a story collection of
  // its own (Kyrgyz in cas-video): it is suggested only on the addresses
  // that show that collection.
  const templateOnly: SuggestionData["templateOnly"] = {}
  for (const template of templateFolders()) {
    for (const iso of templateLanguages(template)) {
      if (!isAvailable(iso)) (templateOnly[iso] ??= []).push(template)
    }
  }

  const fallback: SuggestionData["fallback"] = {}
  const named = (iso: string) => {
    const n = nameFromCatalog(catalog, iso)
    names[iso] ??= [n?.n ?? iso, n?.v ?? n?.n ?? iso]
    return iso
  }
  /** The first candidate the site has, remembering its name. When that one
   *  is shown only with a collection, also the next one with Bible text
   *  (Dari → Persian), for the addresses without the collection. */
  const pick = (candidates: string[]): string | null => {
    const iso = candidates.find((c) => isAvailable(c) || !!templateOnly[c])
    if (!iso) return null
    if (templateOnly[iso]) {
      const other = candidates.find(isAvailable)
      if (other) fallback[iso] = named(other)
    }
    return named(iso)
  }

  const countries: SuggestionData["countries"] = {}
  for (const [country, groups] of Object.entries(table.countries as Record<string, string[][]>)) {
    const isos = groups.map(pick).filter((i): i is string => !!i)
    if (isos.length) countries[country] = [...new Set(isos)].slice(0, MAX_PER_COUNTRY)
  }

  const tags: SuggestionData["tags"] = {}
  for (const [tag, candidates] of Object.entries(table.tags as Record<string, string[]>)) {
    const iso = pick(candidates)
    if (iso) tags[tag] = iso
  }
  // A three-letter browser tag is already the language's code.
  for (const iso of Object.keys(names)) tags[iso] ??= iso

  // A region covers the countries it lists, or the one its code names (mx →
  // MX). Regions kept off the home page are not suggested either.
  const regions: SuggestionData["regions"] = {}
  const regionNames: SuggestionData["regionNames"] = {}
  for (const rc of regionConfigs) {
    if (rc.landing?.unlisted) continue
    const covered = rc.countries ?? (/^[a-z]{2}$/.test(rc.code) ? [rc.code.toUpperCase()] : [])
    for (const c of covered) regions[c.toUpperCase()] ??= rc.code
    if (covered.length) regionNames[rc.code] = rc.name
  }

  const body: SuggestionData = { tags, countries, regions, regionNames, names, templateOnly, fallback }
  return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } })
}
