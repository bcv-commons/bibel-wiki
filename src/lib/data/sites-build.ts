/**
 * config/sites.toml at build time: read it into the `SitesConfig` the
 * browser gets (site-resolve.ts), and write Netlify's host rules for it
 * (`dist/_redirects`, by the integration in astro.config.mjs). Netlify reads
 * `_redirects` before netlify.toml, so these host rules come before
 * netlify.toml's generic language/template rules.
 */
import fs from "node:fs"
import path from "node:path"
import { parse } from "smol-toml"
import type { SiteEntry, SitesConfig } from "./site-resolve"

const ROOT = process.cwd()
const TEMPLATES_DIR = path.join(ROOT, "src/data/content/templates")
const REGIONS_DIR = path.join(ROOT, "config/regions")
const THEMES_DIR = path.join(ROOT, "config/site-themes")

/** config/site-themes/*.css, for every page: each file's rules are written
 *  for its own address (`:root[data-site-theme="<name>"]`). */
export function siteThemesCSS(): string {
  if (!fs.existsSync(THEMES_DIR)) return ""
  return fs
    .readdirSync(THEMES_DIR)
    .filter((f) => f.endsWith(".css"))
    .sort()
    .map((f) => fs.readFileSync(path.join(THEMES_DIR, f), "utf8"))
    .join("\n")
}

interface RawSite {
  hosts?: string[]
  region?: string
  templates?: string[]
  stories_only?: boolean
  level?: number
  languages?: string[]
  title?: string
  theme?: string
  sung?: boolean
}

interface RawSites {
  default?: { templates?: string[] }
  regions?: { host?: string }
  site?: RawSite[]
}

export function templateFolders(): string[] {
  if (!fs.existsSync(TEMPLATES_DIR)) return []
  return fs
    .readdirSync(TEMPLATES_DIR)
    .filter((d) => fs.existsSync(path.join(TEMPLATES_DIR, d, "index.toml")))
    .sort()
}

/** A template's languages: its locales/<iso>.toml files. */
export function templateLanguages(template: string): string[] {
  const dir = path.join(TEMPLATES_DIR, template, "locales")
  if (!fs.existsSync(dir)) return []
  return fs
    .readdirSync(dir)
    .filter((f) => /^[a-z]{3}\.toml$/.test(f))
    .map((f) => f.slice(0, 3))
    .sort()
}

function regionCodes(): string[] {
  if (!fs.existsSync(REGIONS_DIR)) return []
  return fs
    .readdirSync(REGIONS_DIR)
    .filter((f) => f.endsWith(".toml"))
    .map((f) => (parse(fs.readFileSync(path.join(REGIONS_DIR, f), "utf8")) as { code?: string }).code)
    .filter((c): c is string => !!c)
    .sort()
}

/** Pure: the file's contents → the config, checked against the template
 *  folders and region codes that exist (a mistake fails the build). */
export function expandSites(
  raw: RawSites,
  templates: string[],
  regions: string[],
  languagesOf: (template: string) => string[] = () => [],
): SitesConfig {
  const checkTemplates = (list: string[], where: string) => {
    for (const t of list) {
      if (!templates.includes(t)) throw new Error(`config/sites.toml ${where}: no template folder "${t}"`)
    }
    return list
  }
  const defaultTemplates = checkTemplates(raw.default?.templates ?? templates, "[default]")
  const sites: SiteEntry[] = []
  const seen = new Set<string>()
  for (const s of raw.site ?? []) {
    const hosts = (s.hosts ?? []).map((h) => h.toLowerCase())
    const where = hosts.join(", ") || "[[site]] without hosts"
    if (!hosts.length) throw new Error(`config/sites.toml: ${where}`)
    for (const h of hosts) {
      if (seen.has(h)) throw new Error(`config/sites.toml: ${h} is listed twice`)
      seen.add(h)
    }
    if (s.region && !regions.includes(s.region)) throw new Error(`config/sites.toml ${where}: no region "${s.region}"`)
    const list = checkTemplates(s.templates ?? defaultTemplates, where)
    if (s.stories_only && list.length !== 1) {
      throw new Error(`config/sites.toml ${where}: stories_only needs exactly one template`)
    }
    const entry: SiteEntry = { hosts, templates: list }
    if (s.region) entry.region = s.region
    if (s.stories_only) entry.storiesOnly = true
    // A stories-only address offers its template's languages (or the
    // file's own list).
    const languages = s.languages ?? (s.stories_only ? languagesOf(list[0]) : [])
    if (languages.length) entry.languages = languages
    if (s.level === 1 || s.level === 2 || s.level === 3) entry.level = s.level
    if (s.title) entry.title = s.title
    if (s.theme) {
      if (!fs.existsSync(path.join(THEMES_DIR, `${s.theme}.css`))) {
        throw new Error(`config/sites.toml ${where}: no config/site-themes/${s.theme}.css`)
      }
      entry.theme = s.theme
    }
    if (s.sung) entry.sung = true
    sites.push(entry)
  }
  const pattern = raw.regions?.host
  if (pattern) {
    for (const code of regions) {
      const host = pattern.replace("{code}", code).toLowerCase()
      if (!seen.has(host)) {
        seen.add(host)
        sites.push({ hosts: [host], region: code, templates: defaultTemplates })
      }
    }
  }
  return { defaultTemplates, allTemplates: templates, sites }
}

let cached: SitesConfig | null = null

/** config/sites.toml, read once per build. */
export function loadSitesConfig(): SitesConfig {
  if (!cached) {
    const file = path.join(ROOT, "config/sites.toml")
    const raw = fs.existsSync(file) ? (parse(fs.readFileSync(file, "utf8")) as RawSites) : {}
    cached = expandSites(raw, templateFolders(), regionCodes(), templateLanguages)
  }
  return cached
}

/**
 * Pure: Netlify `_redirects` lines for the entries.
 * - An address with a region opens on the region's page (rewrite, so the
 *   address stays).
 * - A stories-only address: its language pages show its template; the
 *   Bible and the other templates redirect to it; with one language, the
 *   address opens on that language's stories. `prerenderedIsos` are
 *   the languages with a page of their own in dist/ (config/prerender-isos.json),
 *   which need forced rules; other languages fall through unforced, so a
 *   real file of one path segment (/robots.txt) is still served.
 */
export function siteRedirects(config: SitesConfig, prerenderedIsos: string[]): string {
  const lines: string[] = ["# Generated from config/sites.toml (src/lib/data/sites-build.ts). Do not edit."]
  for (const s of config.sites) {
    for (const host of s.hosts) {
      const base = `https://${host}`
      const only = s.storiesOnly ? s.templates[0] : null
      lines.push("", `# ${host}`)
      if (s.region) lines.push(`${base}/  /r/${s.region}/  200!`)
      else if (only && s.languages?.length === 1) lines.push(`${base}/  /${s.languages[0]}/${only}/  302!`)
      else if (only) lines.push(`${base}/  /l/${only}/  200!`)
      if (!only) continue
      for (const iso of prerenderedIsos) {
        lines.push(`${base}/${iso}  /l/${only}/?lang=${iso}  200!`)
        lines.push(`${base}/${iso}/  /l/${only}/?lang=${iso}  200!`)
      }
      lines.push(`${base}/:iso  /l/${only}/?lang=:iso  200`)
      lines.push(`${base}/:iso/  /l/${only}/?lang=:iso  200`)
      lines.push(`${base}/:iso/b/*  /:iso/${only}/  302!`)
      lines.push(`${base}/:iso/b  /:iso/${only}/  302!`)
      const others = config.allTemplates.filter((t) => t !== only)
      for (const name of [...new Set(others.flatMap((t) => [t, t.toLowerCase()]))]) {
        lines.push(`${base}/:iso/${name}/*  /:iso/${only}/  302!`)
        lines.push(`${base}/:iso/${name}  /:iso/${only}/  302!`)
        lines.push(`${base}/l/${name}/*  /l/${only}/  302!`)
      }
    }
  }
  return lines.join("\n") + "\n"
}
