/**
 * fetch() for what a page can't show the Bible text without. A server that
 * doesn't begin to answer is given up after a while and asked once more, so
 * that one hanging request can't keep a chapter from opening. (The answer
 * itself may take as long as it takes: whole books come over slow lines.)
 */
// (The text proxy has taken over 10 seconds to answer, and then did.)
export const ANSWER_WITHIN_MS = 20_000

async function attempt(url: string, ms: number): Promise<Response> {
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), ms)
  try {
    return await fetch(url, { signal: abort.signal })
  } finally {
    clearTimeout(timer)
  }
}

/** Rejects like fetch() when neither try is answered. */
export function fetchText(url: string, ms = ANSWER_WITHIN_MS): Promise<Response> {
  return attempt(url, ms).catch(() => attempt(url, ms))
}
