/**
 * Bible Hub's Musical Bible: the Berean Standard Bible sung, one recording
 * per chapter (1,189), public domain. English only.
 *
 * Its addresses:
 *   audio  openbible.com/audio/bsb_musical/BSB_<NN>_<Abc>_<CCC>_M.mp3
 *          (no CORS header: only for an <audio> element, without crossorigin)
 *   page   biblehub.com/audio/<book>/<chapter>?version=BSB&voice=musical
 *
 * (They also have the King James Version sung; the reader shows the BSB.)
 */
import type { SungEdition } from "./sung" // (types only: scripts/check-musical-bible.mjs runs this file in Node)

/** The card for every visitor. While this is false it shows only in a visit
 *  that opened a page with `?sung=1`. */
export const MUSICAL_BIBLE_ENABLED = false

/** USFM book code → its slug, in canon order (the 1-based index is its book number). */
const BOOKS: [string, string][] = (
  "GEN:genesis EXO:exodus LEV:leviticus NUM:numbers DEU:deuteronomy JOS:joshua " +
  "JDG:judges RUT:ruth 1SA:1-samuel 2SA:2-samuel 1KI:1-kings 2KI:2-kings " +
  "1CH:1-chronicles 2CH:2-chronicles EZR:ezra NEH:nehemiah EST:esther JOB:job " +
  "PSA:psalms PRO:proverbs ECC:ecclesiastes SNG:song-of-solomon ISA:isaiah " +
  "JER:jeremiah LAM:lamentations EZK:ezekiel DAN:daniel HOS:hosea JOL:joel " +
  "AMO:amos OBA:obadiah JON:jonah MIC:micah NAM:nahum HAB:habakkuk " +
  "ZEP:zephaniah HAG:haggai ZEC:zechariah MAL:malachi MAT:matthew MRK:mark " +
  "LUK:luke JHN:john ACT:acts ROM:romans 1CO:1-corinthians 2CO:2-corinthians " +
  "GAL:galatians EPH:ephesians PHP:philippians COL:colossians " +
  "1TH:1-thessalonians 2TH:2-thessalonians 1TI:1-timothy 2TI:2-timothy " +
  "TIT:titus PHM:philemon HEB:hebrews JAS:james 1PE:1-peter 2PE:2-peter " +
  "1JN:1-john 2JN:2-john 3JN:3-john JUD:jude REV:revelation"
)
  .split(" ")
  .map((pair) => pair.split(":") as [string, string])

const BOOK_BY_CODE = new Map(BOOKS.map(([code, slug], i) => [code, { num: i + 1, slug }]))

/** Chapters per book, as English Bibles count them, in canon order. */
const CHAPTERS = (
  "50 40 27 36 34 24 21 4 31 24 22 25 29 36 10 13 10 42 150 31 12 8 66 52 5 48 12 14 3 9 1 4 7 3 3 3 2 14 4 " +
  "28 16 24 21 28 16 16 13 6 6 4 4 5 3 6 4 3 1 13 5 5 3 5 1 1 1 22"
)
  .split(" ")
  .map(Number)

/** The place of a chapter that an English Bible has, or null. */
export function canonBook(book: string, chapter: number): { num: number; slug: string } | null {
  const b = BOOK_BY_CODE.get(book.toUpperCase())
  return b && Number.isInteger(chapter) && chapter >= 1 && chapter <= CHAPTERS[b.num - 1] ? b : null
}

const EDITION: SungEdition = { id: "bsb", edition: "Berean Standard Bible" }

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
