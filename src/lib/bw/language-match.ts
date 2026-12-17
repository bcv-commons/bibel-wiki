/** Ranked search over the language list: native name, English name, code. */

import type { PickerLanguage } from "./language-list"

/** Lowercased, without accents: "espanol" finds "Español". */
export function norm(s: string): string {
  return s.normalize("NFD").replace(/\p{Mn}/gu, "").toLowerCase().trim()
}

/** Lower is better; null is no match. */
export function score(lang: Pick<PickerLanguage, "vernacular" | "name" | "iso">, q: string): number | null {
  let best: number | null = null
  for (const field of [lang.vernacular, lang.name, lang.iso]) {
    const f = norm(field)
    const at = f.indexOf(q)
    if (at < 0) continue
    // whole, start, start of a later word, anywhere
    const s = f === q ? 0 : at === 0 ? 1 : f.split(/[\s,()/-]+/).some((w) => w.startsWith(q)) ? 2 : 3
    if (best === null || s < best) best = s
  }
  return best
}

/** Best match first; on ties the widely spoken languages, then those with
 *  full offline text, then by name. */
export function searchLanguages(
  all: PickerLanguage[],
  query: string,
  popular: ReadonlySet<string>,
): PickerLanguage[] {
  const q = norm(query)
  if (!q) return []
  return all
    .map((lang) => ({ lang, s: score(lang, q) }))
    .filter((x): x is { lang: PickerLanguage; s: number } => x.s !== null)
    .sort(
      (a, b) =>
        a.s - b.s ||
        Number(popular.has(b.lang.iso)) - Number(popular.has(a.lang.iso)) ||
        Number(b.lang.pkf) - Number(a.lang.pkf) ||
        a.lang.name.localeCompare(b.lang.name),
    )
    .map((x) => x.lang)
}
