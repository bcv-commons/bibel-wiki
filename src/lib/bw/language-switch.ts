/**
 * Where choosing a reading language leads: the same page in that language,
 * or the language's own start page when the present page has no language
 * (the front page, a region's page, the settings).
 */

const LANG_SEGMENT = /^[a-z]{3}(?:-[a-z0-9]+)*$/
const PAGES_WITHOUT_LANGUAGE = new Set(["r", "settings"])

/**
 * @returns the path after the language, or null when the present page has
 *   no language of its own.
 * @param lockedTemplate the template of a one-template address, whose "/"
 *   shows that template's content (a rewrite, so the path does not say so).
 */
export function pathWithinLanguage(pathname: string, lockedTemplate?: string | null): string | null {
  const parts = pathname.split("/").filter(Boolean)
  if (PAGES_WITHOUT_LANGUAGE.has(parts[0])) return null
  if (parts[0] === "l" || LANG_SEGMENT.test(parts[0] ?? "")) parts.shift()
  else if (!parts.length && !lockedTemplate) return null
  return parts.join("/") || lockedTemplate || ""
}
