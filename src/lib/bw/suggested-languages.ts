/**
 * "Suggested" languages: the visitor's browser languages, then the main
 * languages of the country they are in.
 *
 * Suggestions only. They never change the page that was asked for or the
 * interface language, and the country itself is never shown (label the list
 * "Suggested", not by country): a VPN, a journey or a life abroad makes the
 * country a weak hint, and in some places a Bible site that shows it knows
 * where you are is unsettling.
 *
 * Data: /suggested-languages.json, built with the site
 * (src/pages/suggested-languages.json.ts) from config/country-languages.json
 * (Unicode CLDR; scripts/update-country-languages.mjs), limited to the
 * languages the site has. The country comes from the edge function at
 * /geo.json (netlify/edge-functions/geo.js), asked once and kept in this
 * browser. To try a country locally, open any page with ?country=KG
 * (?country= with nothing clears it).
 */

import { currentAllowedTemplates, currentLanguages } from "../data/site-resolve"

export interface SuggestionData {
  /** Browser language tag ("ky", "fa-AF", lower-case language) → ISO 639-3. */
  tags: Record<string, string>
  /** ISO 3166 country → its main languages (ISO 639-3), most spoken first. */
  countries: Record<string, string[]>
  /** Country → the region (config/regions/<id>.toml) that covers it. */
  regions: Record<string, string>
  /** Region id → its name per interface language. */
  regionNames: Record<string, Record<string, string>>
  /** ISO 639-3 → [English name, own name]. */
  names: Record<string, [string, string]>
  /** Languages with no Bible text, only these story collections: suggested
   *  only where one of them is shown (config/sites.toml). */
  templateOnly: Record<string, string[]>
  /** For such a language, the one to suggest in its place where its
   *  collections are not shown (Dari → Persian). */
  fallback: Record<string, string>
}

export interface SuggestedLanguage {
  iso: string
  /** English name. */
  name: string
  /** The language's own name. */
  vernacular: string
}

export interface Suggestions {
  languages: SuggestedLanguage[]
  /** The region page covering the visitor's country, if there is one. */
  region: { id: string; name: Record<string, string> } | null
}

/** At most this many from the browser's list, then from the country's. */
const MAX_BROWSER = 3
const MAX_COUNTRY = 5

const COUNTRY_KEY = "bw-country"
const COUNTRY_TEST_KEY = "bw-country-test"
/** Ask again after a week: people travel and move. */
const COUNTRY_TTL_MS = 7 * 24 * 60 * 60 * 1000

/** The ISO 639-3 language for a browser tag such as "ky-KG" or "fa-AF". */
export function languageForTag(data: SuggestionData, tag: string): string | null {
  const [lang, ...rest] = tag.split("-")
  const language = lang.toLowerCase()
  const country = rest.find((p) => /^[A-Za-z]{2}$/.test(p))?.toUpperCase()
  return (country && data.tags[`${language}-${country}`]) || data.tags[language] || null
}

/**
 * The suggested languages (ISO 639-3), best first: the browser's own, then
 * the country's. `only` limits them to an address's languages and
 * `templates` says which story collections the address shows
 * (config/sites.toml); null for either means no limit.
 */
export function pickSuggestions(
  data: SuggestionData,
  browserTags: readonly string[],
  country: string | null,
  only: readonly string[] | null = null,
  templates: readonly string[] | null = null,
): string[] {
  const shown = (iso: string) => {
    const needs = data.templateOnly[iso]
    return !needs || !templates || needs.some((t) => templates.includes(t))
  }
  const ok = (iso: string | null | undefined): iso is string =>
    !!iso && !!data.names[iso] && (!only || only.includes(iso))
  const out: string[] = []
  const add = (isos: Array<string | null>, max: number) => {
    let n = 0
    for (const first of isos) {
      if (n === max) break
      const iso = first && !shown(first) ? data.fallback[first] : first
      if (!ok(iso) || out.includes(iso)) continue
      out.push(iso)
      n++
    }
  }
  add(browserTags.map((t) => languageForTag(data, t)), MAX_BROWSER)
  add((country && data.countries[country.toUpperCase()]) || [], MAX_COUNTRY)
  return out
}

/** A ?country= value on any page overrides the detected country until the
 *  tab closes (?country= with nothing clears it). For trying this out. */
function testCountry(): string | null {
  try {
    const param = new URLSearchParams(window.location.search).get("country")
    if (param !== null) {
      if (/^[A-Za-z]{2}$/.test(param)) sessionStorage.setItem(COUNTRY_TEST_KEY, param.toUpperCase())
      else sessionStorage.removeItem(COUNTRY_TEST_KEY)
    }
    return sessionStorage.getItem(COUNTRY_TEST_KEY)
  } catch {
    return null
  }
}

let countryPromise: Promise<string | null> | null = null

/** The visitor's country (ISO 3166), or null when it is not known. */
export function loadCountry(): Promise<string | null> {
  if (typeof window === "undefined") return Promise.resolve(null)
  const test = testCountry()
  if (test) return Promise.resolve(test)
  if (countryPromise) return countryPromise
  countryPromise = (async () => {
    try {
      const saved = JSON.parse(localStorage.getItem(COUNTRY_KEY) ?? "null") as { c: string; t: number } | null
      if (saved && typeof saved.c === "string" && Date.now() - saved.t < COUNTRY_TTL_MS) return saved.c
    } catch {
      /* ask again */
    }
    try {
      const res = await fetch("/geo.json")
      if (!res.ok) return null
      const country = ((await res.json()) as { country?: string | null }).country
      if (!country || !/^[A-Z]{2}$/.test(country)) return null
      try {
        localStorage.setItem(COUNTRY_KEY, JSON.stringify({ c: country, t: Date.now() }))
      } catch {
        /* private mode */
      }
      return country
    } catch {
      return null
    }
  })()
  return countryPromise
}

let dataPromise: Promise<SuggestionData | null> | null = null

function loadData(): Promise<SuggestionData | null> {
  dataPromise ??= fetch("/suggested-languages.json")
    .then((r) => (r.ok ? (r.json() as Promise<SuggestionData>) : null))
    .catch(() => null)
  return dataPromise
}

/** The suggestions for this visitor on this address. Empty when nothing is
 *  known; never throws. */
export async function loadSuggestions(): Promise<Suggestions> {
  const none: Suggestions = { languages: [], region: null }
  if (typeof window === "undefined") return none
  const [data, country] = await Promise.all([loadData(), loadCountry()])
  if (!data) return none
  const browser = navigator.languages?.length ? navigator.languages : [navigator.language]
  const languages = pickSuggestions(
    data,
    browser.filter(Boolean),
    country,
    currentLanguages(),
    currentAllowedTemplates(),
  ).map((iso) => ({
    iso,
    name: data.names[iso][0],
    vernacular: data.names[iso][1],
  }))
  const id = country ? data.regions[country] : undefined
  return { languages, region: id ? { id, name: data.regionNames[id] ?? {} } : null }
}
