#!/usr/bin/env node
/**
 * Update config/country-languages.json: the main languages of each country,
 * used for the "Suggested" languages (src/lib/bw/suggested-languages.ts).
 *
 * Run via: pnpm update-country-languages
 *
 * Source: Unicode CLDR (the cldr-core package, pinned below).
 *   - supplemental/territoryInfo.json: per country, each language's share of
 *     the population and whether it is official there.
 *   - supplemental/aliases.json: which ISO 639-3 codes a CLDR language tag
 *     stands for ("ky" = kir; "zh" = cmn or zho; "fa-AF" = prs).
 *
 * The output is NOT limited to the languages this site has: which of them are
 * available changes with every data release, so that is decided when the site
 * is built (src/pages/suggested-languages.json.ts).
 *
 * Output:
 *   tags       CLDR language tag → ISO 639-3 candidates, best first. Used for
 *              the visitor's browser languages.
 *   countries  ISO 3166 country → its main languages, most spoken first; each
 *              language is a list of ISO 639-3 candidates, best first.
 */

import { writeFileSync } from "node:fs"

const CLDR = "47.0.0"
const BASE = `https://cdn.jsdelivr.net/npm/cldr-core@${CLDR}/supplemental`
const OUT = "config/country-languages.json"

/** A language counts as a main language of a country when it is official
 *  there or at least this share of the population speaks it. */
const MIN_PERCENT = 5
/** ...and a language official in only part of a country, this share
 *  (Hawaiian in the US is official in one state, spoken by 0.01%). */
const MIN_REGIONAL_PERCENT = 1
/** Languages kept per country (the site shows fewer: only those it has). */
const MAX_PER_COUNTRY = 10

/** ISO 639-3 codes CLDR's aliases do not give, added by hand: the individual
 *  language most Bible catalogs use for a macrolanguage tag. */
const EXTRA = {
  ps: ["pbt", "pus"],
  ku: ["kmr", "kur"],
  sq: ["als", "sqi"],
  ms: ["zsm", "zlm", "msa"],
  ne: ["npi", "nep"],
  or: ["ory", "ori"],
  mn: ["khk", "mon"],
  az: ["azj", "aze"],
  et: ["ekk", "est"],
  lv: ["lvs", "lav"],
  mg: ["plt", "mlg"],
  qu: ["quz", "quy", "que"],
  ay: ["ayr", "aym"],
  gn: ["gug", "grn"],
  om: ["gaz", "orm"],
  kg: ["kng", "kon"],
  ff: ["fuf", "fuv", "ful"],
  yi: ["ydd", "yid"],
  no: ["nob", "nor"],
  sw: ["swh", "swa"],
  zh: ["cmn", "zho"],
  ar: ["arb", "ara"],
  fa: ["pes", "fas"],
  uz: ["uzn", "uzb"],
}

async function get(file) {
  const res = await fetch(`${BASE}/${file}`)
  if (!res.ok) throw new Error(`${file}: ${res.status} ${res.statusText}`)
  return res.json()
}

console.log(`\n── Updating country languages from CLDR ${CLDR} ──\n`)

const territories = (await get("territoryInfo.json")).supplemental.territoryInfo
const aliases = (await get("aliases.json")).supplemental.metadata.alias.languageAlias

// CLDR tag → ISO 639-3 candidates. An alias maps a three-letter code to the
// tag CLDR uses instead: "macrolanguage" marks the individual language a
// macrolanguage tag usually means (cmn → zh), "overlong" the plain
// three-letter form of a two-letter tag (zho → zh, prs → fa-AF).
const individual = {}
const plain = {}
for (const [code, alias] of Object.entries(aliases)) {
  if (!/^[a-z]{3}$/.test(code)) continue
  const tag = alias._replacement
  if (alias._reason === "macrolanguage") (individual[tag] ??= []).push(code)
  else if (alias._reason === "overlong") (plain[tag] ??= []).push(code)
}

const tags = {}
for (const tag of new Set([...Object.keys(individual), ...Object.keys(plain), ...Object.keys(EXTRA)])) {
  const list = [...(EXTRA[tag] ?? []), ...(individual[tag] ?? []), ...(plain[tag] ?? [])]
  tags[tag] = [...new Set(list)]
}

/** ISO 639-3 candidates for a CLDR language tag as spoken in a country. */
function candidates(tag, country) {
  const lang = tag.split(/[_-]/)[0]
  const list = [...(tags[`${lang}-${country}`] ?? []), ...(tags[lang] ?? [])]
  if (!list.length && /^[a-z]{3}$/.test(lang)) list.push(lang)
  return [...new Set(list)]
}

const OFFICIAL = new Set(["official", "de_facto_official", "official_regional"])

const countries = {}
for (const [country, info] of Object.entries(territories)) {
  if (!/^[A-Z]{2}$/.test(country) || country === "ZZ") continue
  const rows = Object.entries(info.languagePopulation ?? {})
    .map(([tag, v]) => ({
      tag,
      percent: Number(v._populationPercent ?? 0),
      official:
        OFFICIAL.has(v._officialStatus) &&
        (v._officialStatus !== "official_regional" || Number(v._populationPercent ?? 0) >= MIN_REGIONAL_PERCENT),
    }))
    .filter((r) => r.official || r.percent >= MIN_PERCENT)
    .sort((a, b) => b.percent - a.percent)

  const seen = new Set()
  const out = []
  for (const r of rows) {
    const list = candidates(r.tag, country)
    if (!list.length || list[0] === "und" || seen.has(list[0])) continue
    seen.add(list[0])
    out.push(list)
    if (out.length === MAX_PER_COUNTRY) break
  }
  if (out.length) countries[country] = out
}

const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)))
const body = {
  source: `Unicode CLDR ${CLDR} (cldr-core: supplemental/territoryInfo.json, supplemental/aliases.json)`,
  note: "Generated by scripts/update-country-languages.mjs. Do not edit by hand.",
  tags: sorted(tags),
  countries: sorted(countries),
}

// One country (or tag) per line: compact, and a diff shows what changed.
const lines = (o) =>
  Object.entries(o)
    .map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`)
    .join(",\n")
writeFileSync(
  OUT,
  `{\n  "source": ${JSON.stringify(body.source)},\n  "note": ${JSON.stringify(body.note)},\n` +
    `  "tags": {\n${lines(body.tags)}\n  },\n  "countries": {\n${lines(body.countries)}\n  }\n}\n`,
)

console.log(`  ✓ ${OUT}: ${Object.keys(countries).length} countries, ${Object.keys(tags).length} tags\n`)
