/**
 * TheSinging.Bible (thesinging.bible): every chapter sung word for word, for
 * the player card in the reader (../reader/SingingPlayer.svelte) and the
 * links to their site. Used by agreement with them.
 *
 * Its catalog (`/manifest.json`) has no CORS header, so what it covers is
 * kept here (2026-12-16; `node scripts/check-singing-bible.mjs` compares):
 *
 *   sbe  English (Berean Standard Bible)  all 1,189 chapters, 20 styles
 *   rv9  Spanish (Reina-Valera 1909)      all 1,189 chapters, 2 styles
 *   rom  Romanian                         John only, 1 style
 *
 * Its addresses:
 *   audio  audio.thesinging.bible/<id>/<voice>/<age>/<style>/<NN-slug>/<CCC>.mp3
 *          (no CORS header: only for an <audio> element, without crossorigin)
 *   page   /bible/<slug>/<chapter>?style=&voice=, with lang=es for Spanish (it
 *          only reads `lang` together with a style or voice); Romanian needs
 *          the player's hash, #<id>/<voice>/<age>/<style>/<NN-slug>/<chapter>
 */

const ORIGIN = "https://thesinging.bible"
const AUDIO_ORIGIN = "https://audio.thesinging.bible"

/** The card for every visitor. While this is false it shows only in a visit
 *  that opened a page with `?sung=1`, for trying it and showing it. */
export const SINGING_BIBLE_ENABLED = false

const PREVIEW_KEY = "bw-sung-preview"

/** A visit that opened a page with `?sung=1`: shows every player (./sung.ts). */
export function sungPreview(): boolean {
  if (typeof window === "undefined") return false
  try {
    if (new URLSearchParams(window.location.search).get("sung") === "1") sessionStorage.setItem(PREVIEW_KEY, "1")
    return sessionStorage.getItem(PREVIEW_KEY) === "1"
  } catch {
    return false
  }
}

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

export type SungVoice = "male" | "female"
export type SungStyle = { id: string; name: string }
/** Empty where an edition leaves no choice. */
export type SungChoice = { style: string; voice: SungVoice | "" }

export interface SungEdition {
  id: string
  /** The text that is sung: not always the one on screen. */
  edition: string
  voices: SungVoice[]
  /** The first is where a visitor starts. Names as TheSinging.Bible writes them. */
  styles: SungStyle[]
  /** Only these books; every book when left out. */
  books?: string[]
}

const styles = (list: string): SungStyle[] =>
  list.split("|").map((s) => {
    const [id, name] = s.split(":")
    return { id, name }
  })

export const SUNG: Record<string, SungEdition> = {
  eng: {
    id: "sbe",
    edition: "Berean Standard Bible",
    voices: ["male", "female"],
    styles: styles(
      "country:Country|sea-shanty:Sea Shanty/Pirate|praise:Praise|opera:Dramatic/Opera|hip-hop:Hip-Hop|rnb:R&B/Soul|" +
        "lullaby:Calming/Lullaby|hard-rock:Hard Rock|childrens-choir:Children's Choir|contemporary-pop:Contemporary Pop|" +
        "african-dance:African Dance|jazz:Jazz|reggae:Reggae|latin:Latin|adult-choir:Adult Choir|" +
        "barbershop:Barbershop Quartet|rap:Rap|gospel:Gospel|gregorian-chant:Gregorian Echoes|choir-of-angels:Choir of Angels",
    ),
  },
  spa: {
    id: "rv9",
    edition: "Reina-Valera 1909",
    voices: ["male", "female"],
    styles: styles("alabanza:Alabanza|spanish-ballad:Balada Pop Latina"),
  },
  ron: {
    id: "rom",
    edition: "Română",
    voices: ["male", "female"],
    styles: styles("contemporary-pop:Pop Contemporan"),
    books: ["JHN"],
  },
}

/** The place of a chapter that an English Bible has, or null. */
export function canonBook(book: string, chapter: number): { num: number; slug: string } | null {
  const b = BOOK_BY_CODE.get(book.toUpperCase())
  return b && Number.isInteger(chapter) && chapter >= 1 && chapter <= CHAPTERS[b.num - 1] ? b : null
}

/** What there is to choose from for a chapter, or null when it isn't sung. */
export function sungOptions(iso: string, book: string, chapter: number): SungEdition | null {
  const e = Object.hasOwn(SUNG, iso) ? SUNG[iso] : undefined
  if (!e || !canonBook(book, chapter)) return null
  return e.books && !e.books.includes(book.toUpperCase()) ? null : e
}

/** A saved choice made good: what an edition doesn't have becomes its default. */
export function sungChoice(e: SungEdition, saved?: Partial<Record<keyof SungChoice, unknown>> | null): SungChoice {
  return {
    style: e.styles.find((s) => s.id === saved?.style)?.id ?? e.styles[0]?.id ?? "",
    voice: e.voices.find((v) => v === saved?.voice) ?? e.voices[0] ?? "",
  }
}

const bookPath = (b: { num: number; slug: string }) => `${String(b.num).padStart(2, "0")}-${b.slug}`
const recording = (e: SungEdition, c: SungChoice) =>
  `${e.id}/${c.voice}/${c.style === "childrens-choir" ? "child" : "adult"}/${c.style}`

/** The recording of a chapter, or null when it isn't sung. */
export function sungAudioUrl(iso: string, book: string, chapter: number, choice: SungChoice): string | null {
  const e = sungOptions(iso, book, chapter)
  if (!e) return null
  const b = BOOK_BY_CODE.get(book.toUpperCase())!
  return `${AUDIO_ORIGIN}/${recording(e, choice)}/${bookPath(b)}/${String(chapter).padStart(3, "0")}.mp3`
}

/** TheSinging.Bible's page for this chapter, or null when it has no song for
 *  it. Without a choice, English opens in the listener's own style there. */
export function singingBibleUrl(iso: string, book: string, chapter: number, choice?: SungChoice): string | null {
  const e = sungOptions(iso, book, chapter)
  if (!e) return null
  const b = BOOK_BY_CODE.get(book.toUpperCase())!
  if (e.id === "rom") return `${ORIGIN}/#${recording(e, choice ?? sungChoice(e))}/${bookPath(b)}/${chapter}`
  const q = new URLSearchParams()
  if (e.id === "rv9") q.set("lang", "es")
  if (choice || e.id === "rv9") q.set("style", (choice ?? sungChoice(e)).style)
  if (choice) q.set("voice", choice.voice)
  return `${ORIGIN}/bible/${b.slug}/${chapter}${q.size ? `?${q}` : ""}`
}
