import { fetchText } from "./fetch-text"
import { pkfUrl } from "./pkf-url"

/**
 * A language's default text source per testament, worked out while the app
 * runs from bcv-commons/bibles' per-language `overlap.json`
 * (doc/catalog-overlap.md): the source highest in the file's own `priority`
 * order across all of the language's clusters. helloAO candidates must cover
 * a real part of the testament (an excerpt of two books must not win over a
 * whole testament from a lower-priority source).
 *
 * Replaces the build-time `source-catalog.json`: same rule, applied to one
 * language's small file (1-3 KB compressed) instead of all languages at once.
 */

export interface ResolvedSource {
  provider: "pkf" | "helloao" | "dbt"
  id?: string
}

export interface OverlapCluster {
  ids: string[]
  /** Only on an unverified "closest guess" singleton: never a same-edition twin. */
  likely?: string
}

export interface LanguageOverlap {
  priority?: string[]
  entries?: Record<string, OverlapCluster[]>
}

const PROVIDER_BY_PREFIX: Record<string, ResolvedSource["provider"]> = { d: "dbt", h: "helloao", p: "pkf" }
const DEFAULT_PRIORITY = ["pkf", "helloao", "dbt"]
/** A helloAO translation below this many books is treated as an excerpt. */
export const MIN_HELLOAO_BOOKS = { nt: 15, ot: 20 } as const

/**
 * Pure: the default source of (iso, canon). `helloaoBooks(id)` gives a
 * helloAO translation's book count (null when unknown: then it is accepted,
 * as the build-time rule did without helloAO's catalog). When no helloAO
 * candidate is big enough, the first candidate of the highest-priority
 * source is used, as before.
 */
export function pickDefaultTextSource(
  overlap: LanguageOverlap | null,
  iso: string,
  canon: "nt" | "ot",
  helloaoBooks: (id: string) => number | null,
): ResolvedSource | null {
  const clusters = overlap?.entries?.[`${iso}:${canon}`]
  if (!clusters?.length) return null
  const allIds = clusters.flatMap((c) => c.ids ?? [])
  const priority = overlap?.priority ?? DEFAULT_PRIORITY
  let fallback: string | null = null
  let winner: string | null = null
  for (const provider of priority) {
    const candidates = allIds.filter((x) => {
      const prefix = x.split(":")[0]
      return prefix === provider || PROVIDER_BY_PREFIX[prefix] === provider
    })
    if (!candidates.length) continue
    fallback ??= candidates[0]
    const match =
      provider === "helloao"
        ? candidates.find((x) => {
            const n = helloaoBooks(x.slice(2))
            return n == null || n >= MIN_HELLOAO_BOOKS[canon]
          })
        : candidates[0]
    if (match) {
      winner = match
      break
    }
  }
  const pick = winner ?? fallback
  if (!pick) return null
  const [prefix, ...rest] = pick.split(":")
  const provider = PROVIDER_BY_PREFIX[prefix]
  // Sources the reader has no direct provider for (published editions,
  // inScript) are reached through text-route instead.
  if (!provider) return null
  return provider === "pkf" ? { provider } : { provider, id: rest.join(":") }
}

// ── loading ──────────────────────────────────────────────────────────────

const overlapCache = new Map<string, Promise<LanguageOverlap | null>>()

/** The language's `catalog/<iso[0]>/<iso>/overlap.json`, once per session. */
export function loadLanguageOverlap(iso: string): Promise<LanguageOverlap | null> {
  const cached = overlapCache.get(iso)
  if (cached) return cached
  const p = fetchText(pkfUrl(`/catalog/${iso[0]}/${iso}/overlap.json`))
    .then((r) => (r.ok ? (r.json() as Promise<LanguageOverlap>) : null))
    .catch(() => {
      overlapCache.delete(iso) // not reached: asked again next time
      return null
    })
  overlapCache.set(iso, p)
  return p
}

const HELLOAO_API = "https://bible.helloao.org/api"
const bookCountCache = new Map<string, Promise<number | null>>()

/** A helloAO translation's number of books (its books.json, which the
 *  reader loads anyway when it reads that translation). */
function helloaoBookCount(id: string): Promise<number | null> {
  const cached = bookCountCache.get(id)
  if (cached) return cached
  const p = fetchText(`${HELLOAO_API}/${encodeURIComponent(id)}/books.json`)
    .then((r) => (r.ok ? (r.json() as Promise<{ books?: unknown[] }>) : null))
    .then((d) => (Array.isArray(d?.books) ? d!.books.length : null))
    .catch(() => {
      bookCountCache.delete(id)
      return null
    })
  bookCountCache.set(id, p)
  return p
}

/** The default source of (iso, canon), or null when the language's overlap
 *  file has nothing for it (single-source languages: the resolver's other
 *  tiers, from media.json and text-route.json, cover those). */
export async function resolveDefaultTextSource(iso: string, canon: "nt" | "ot"): Promise<ResolvedSource | null> {
  const overlap = await loadLanguageOverlap(iso)
  const clusters = overlap?.entries?.[`${iso}:${canon}`]
  if (!clusters?.length) return null
  // Book counts only for the helloAO candidates that could win, in priority
  // order, so usually one small request or none.
  const helloIds = clusters.flatMap((c) => c.ids).filter((x) => x.startsWith("h:")).map((x) => x.slice(2))
  const counts = new Map<string, number | null>()
  const priority = overlap?.priority ?? DEFAULT_PRIORITY
  const helloRank = priority.indexOf("helloao")
  const higherExists = priority
    .slice(0, helloRank < 0 ? 0 : helloRank)
    .some((p) => clusters.some((c) => c.ids.some((x) => PROVIDER_BY_PREFIX[x.split(":")[0]] === p || x.split(":")[0] === p)))
  if (!higherExists) {
    for (const id of helloIds) {
      const n = await helloaoBookCount(id)
      counts.set(id, n)
      if (n == null || n >= MIN_HELLOAO_BOOKS[canon]) break
    }
  }
  return pickDefaultTextSource(overlap, iso, canon, (id) => (counts.has(id) ? counts.get(id)! : null))
}
