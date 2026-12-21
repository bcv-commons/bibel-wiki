/**
 * Which entry of config/sites.toml applies to the current address, and what
 * it allows. Pure and browser-safe: the build (sites-build.ts) turns the
 * file into a `SitesConfig`, BaseLayout puts it on `window.__BW_SITES`, and
 * the stores read it from there. BaseLayout's inline head script repeats
 * `pickSite` in plain JavaScript (it runs before any module); keep the two
 * in step.
 */

export interface SiteEntry {
  hosts: string[]
  region?: string
  templates: string[]
  storiesOnly?: boolean
  level?: 1 | 2 | 3
  /** Stories-only: the languages offered (the template's own). */
  languages?: string[]
  /** The name in the header, instead of "Bibel Wiki". */
  title?: string
  /** A look of its own: config/site-themes/<theme>.css. */
  theme?: string
  /** Stories play the chapter sung (lib/bw/sung.ts) where there is a song. */
  sung?: boolean
}

export interface SitesConfig {
  /** Templates shown on an address no entry lists. */
  defaultTemplates: string[]
  /** Every template folder, to tell a template path from any other. */
  allTemplates: string[]
  sites: SiteEntry[]
}

/** The query parameter that tries an entry on any address (kept per tab). */
export const SITE_QUERY = "site"
const SITE_OVERRIDE_KEY = "bw-site"

/** Pure: the entry for a host, or null for the default. */
export function pickSite(config: SitesConfig, host: string): SiteEntry | null {
  const h = host.toLowerCase()
  return config.sites.find((s) => s.hosts.includes(h)) ?? null
}

/** Pure: the templates an entry (or the default) shows. */
export function allowedTemplatesFor(config: SitesConfig, site: SiteEntry | null): string[] {
  return site ? site.templates : config.defaultTemplates
}

/** Pure: whether a template may be shown, ignoring case (URLs may be lower case). */
export function isTemplateAllowed(allowed: string[], template: string): boolean {
  const t = template.toLowerCase()
  return allowed.some((a) => a.toLowerCase() === t)
}

/**
 * Pure: where the visitor must go instead of `pathname`, or null to stay.
 * A template the address doesn't show → the language's home page; on a
 * stories-only address the Bible and the language page → its template; with
 * one language, the pages without a language → that language's.
 */
export function siteRedirect(config: SitesConfig, site: SiteEntry | null, pathname: string): string | null {
  const allowed = allowedTemplatesFor(config, site)
  const known = (t: string) => config.allTemplates.some((a) => a.toLowerCase() === t.toLowerCase())
  const only = site?.storiesOnly ? site.templates[0] : null
  const m = /^\/([a-z]{3}(?:-[a-z0-9]+)*|l)\/([^/]+)/.exec(pathname)
  if (m && m[2] !== "b" && known(m[2]) && !isTemplateAllowed(allowed, m[2])) {
    const iso = m[1] === "l" ? null : m[1]
    if (only) return iso ? `/${iso}/${only}/` : `/l/${only}/`
    return iso ? `/${iso}/` : "/"
  }
  const iso = /^\/([a-z]{3}(?:-[a-z0-9]+)*)(?:\/|$)/.exec(pathname)?.[1]
  if (iso && site?.languages && !site.languages.includes(iso)) return "/"
  if (only && site?.languages?.length === 1) {
    const rest = pathname === "/" ? "" : new RegExp(`^/l/${only}(/.*)?$`, "i").exec(pathname)?.[1]
    if (rest != null) return `/${site.languages[0]}/${only}${rest || "/"}`
  }
  if (only) {
    const lang = /^\/([a-z]{3}(?:-[a-z0-9]+)*)(?:\/b(?:\/.*)?)?\/?$/.exec(pathname)
    if (lang) return `/${lang[1]}/${only}/`
  }
  return null
}

declare global {
  interface Window {
    __BW_SITES?: SitesConfig
  }
}

/** The host whose entry applies: `?site=<host>` (remembered for the tab)
 *  or the real one. */
export function currentHost(): string {
  if (typeof window === "undefined") return ""
  try {
    const q = new URLSearchParams(window.location.search).get(SITE_QUERY)
    if (q !== null) {
      if (q) sessionStorage.setItem(SITE_OVERRIDE_KEY, q.toLowerCase())
      else sessionStorage.removeItem(SITE_OVERRIDE_KEY)
    }
    return sessionStorage.getItem(SITE_OVERRIDE_KEY) || window.location.hostname
  } catch {
    return window.location.hostname
  }
}

/** The current address's entry (null: the default). */
export function currentSite(): SiteEntry | null {
  const config = typeof window !== "undefined" ? window.__BW_SITES : undefined
  return config ? pickSite(config, currentHost()) : null
}

/** The languages the current address offers, or null for all. */
export function currentLanguages(): string[] | null {
  return currentSite()?.languages ?? null
}

/** The templates the current address shows; every one when unknown. */
export function currentAllowedTemplates(): string[] | null {
  const config = typeof window !== "undefined" ? window.__BW_SITES : undefined
  return config ? allowedTemplatesFor(config, pickSite(config, currentHost())) : null
}
