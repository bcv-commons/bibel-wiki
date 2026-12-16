/**
 * Bible Hub's Musical Bible: the Berean Standard Bible sung, one recording
 * per chapter (1,189), public domain. English only, without a choice of style
 * or voice. A second player beside TheSinging.Bible's (./sung.ts).
 *
 * Its addresses:
 *   audio  openbible.com/audio/bsb_musical/BSB_<NN>_<Abc>_<CCC>_M.mp3
 *          (no CORS header: only for an <audio> element, without crossorigin)
 *   page   biblehub.com/audio/<book>/<chapter>?version=BSB&voice=musical
 *
 * (They also have the King James Version sung; the reader shows the BSB.)
 */
import { canonBook, type SungEdition } from "./singing-bible.ts" // (.ts: scripts/check-singing-bible.mjs runs this in Node)

/** The card for every visitor. While this is false it shows only in a visit
 *  that opened a page with `?sung=1`. */
export const MUSICAL_BIBLE_ENABLED = false

const EDITION: SungEdition = { id: "bsb", edition: "Berean Standard Bible", voices: [], styles: [] }

export function musicalOptions(iso: string, book: string, chapter: number): SungEdition | null {
  return iso === "eng" && canonBook(book, chapter) ? EDITION : null
}

export function musicalAudioUrl(iso: string, book: string, chapter: number): string | null {
  if (!musicalOptions(iso, book, chapter)) return null
  const code = book.toUpperCase()
  // Their abbreviations are the usual codes, but for Titus.
  const abbr = code === "TIT" ? "Tts" : code.replace(/[A-Z]+/, (w) => w[0] + w.slice(1).toLowerCase())
  const num = String(canonBook(code, chapter)!.num).padStart(2, "0")
  return `https://openbible.com/audio/bsb_musical/BSB_${num}_${abbr}_${String(chapter).padStart(3, "0")}_M.mp3`
}

export function musicalPageUrl(iso: string, book: string, chapter: number): string | null {
  if (!musicalOptions(iso, book, chapter)) return null
  const slug = book.toUpperCase() === "SNG" ? "songs" : canonBook(book, chapter)!.slug.replace("-", "_")
  return `https://biblehub.com/audio/${slug}/${chapter}?version=BSB&voice=musical`
}
