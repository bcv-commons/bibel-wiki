import { describe, it, expect } from "vitest"
import { draftChapterToUsj, draftEditions, draftFor, draftNames, parseDraftChapter } from "./drafts"
import { usjChapterToSofriaNative } from "../sofria/vendor/helloao/usj_to_sofria_native.mjs"
import { chapterVerses } from "../sofria"
import { chapterNumbers, nearestChapter, type CatalogDoc } from "../reader/catalog"
import { parseBiblePath, isReaderPath } from "../reader/bible-url"

const MD = `---
book: GEN
chapter: 20
partial: "1-2, 4"
status:
  maturity: "Udkast"
  translation: "Maskinudkast fra grundteksten"
  date: "09.10.2026"
status_labels: ["Modenhed", "Oversættelse", "Eksegetisk bearbejdning", "Litterært tjek", "Dato for denne version"]
---
# 1 Mosebog, kapitel 20

## Abraham og Sara
20:1\tAbraham brød op derfra.
20:2\tsagde Abraham: >>Hun er min søster.<<
## Abimelek
20:4\tAbimelek var ikke kommet hende nær.
`

describe("draft chapters", () => {
  it("reads the status, the headings and the verses", () => {
    const c = parseDraftChapter(MD)
    expect(c.title).toBe("1 Mosebog, kapitel 20")
    expect(c.status.partial).toBe("1-2, 4")
    expect(c.status.fields).toEqual([
      { label: "Modenhed", value: "Udkast" },
      { label: "Oversættelse", value: "Maskinudkast fra grundteksten" },
      { label: "Dato for denne version", value: "09.10.2026" },
    ])
    expect(c.lines).toEqual([
      { heading: "Abraham og Sara" },
      { verse: "1", text: "Abraham brød op derfra." },
      { verse: "2", text: "sagde Abraham: >>Hun er min søster.<<" },
      { heading: "Abimelek" },
      { verse: "4", text: "Abimelek var ikke kommet hende nær." },
    ])
  })

  it("renders through the same converter as every other text", () => {
    const doc = usjChapterToSofriaNative(draftChapterToUsj("GEN", 20, parseDraftChapter(MD)), { lang: "dan", abbr: "x" })
    expect(chapterVerses(doc).map((v) => [v.num, v.text])).toEqual([
      [1, "Abraham brød op derfra."],
      [2, "sagde Abraham: >>Hun er min søster.<<"],
      [4, "Abimelek var ikke kommet hende nær."],
    ])
    expect(JSON.stringify(doc)).toContain("Abraham og Sara")
  })

  it("is an entry of its own, named as a draft", () => {
    const dan = draftFor("dan-x-tanakh")
    expect(dan?.language).toBe("dan")
    expect(draftNames(dan!).n).toBe("Danish (Tanakh draft)")
    expect(draftFor("dan")).toBeUndefined()
    expect(draftEditions().every((d) => /^[a-z]{3}(-[a-z0-9]+)+$/.test(d.code))).toBe(true)
  })
})

describe("a book with only some chapters", () => {
  const doc = { versesByChapters: { "20": {}, "21": {}, "30": {} } } as unknown as CatalogDoc
  it("opens at the next chapter it has", () => {
    expect(chapterNumbers(doc)).toEqual([20, 21, 30])
    expect(nearestChapter(doc, 1)).toBe(20)
    expect(nearestChapter(doc, 21)).toBe(21)
    expect(nearestChapter(doc, 25)).toBe(30)
    expect(nearestChapter(doc, 40)).toBe(30)
  })
})

describe("addresses of an entry with a suffix", () => {
  it("are read like a language's", () => {
    expect(parseBiblePath("/dan-x-tanakh/b/gen/20")).toEqual({ iso: "dan-x-tanakh", book: "GEN", chapter: 20 })
    expect(parseBiblePath("/eng/b/gen/2")).toEqual({ iso: "eng", book: "GEN", chapter: 2 })
    expect(isReaderPath("/gsw-be-x-tanakh/")).toBe(true)
    expect(isReaderPath("/settings/notes")).toBe(false)
  })
})

describe("a draft's alignment", () => {
  const md = "---\nbook: GEN\nchapter: 1\n---\n# T\n\n## H\n1:1\tAm Aafang het Gott\n1:2\tD Ärde\n"
  const hash = async (s: string) =>
    [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("")

  it("is read when its checksum is the text's", async () => {
    const { parseDraftAlignment } = await import("./drafts")
    const sum = await hash("1:1:Am Aafang het Gott\n1:2:D Ärde")
    const al = await parseDraftAlignment(md, `# full alignment\n# text ${sum}\n1\t0:1 1:3\t2:0\ta\n2\t0:1 !1\t\tb\n`)
    expect(al?.verses.get(1)).toEqual({ compact: "0:1 1:3", fn: "2:0" })
    expect(al?.verses.get(2)).toEqual({ compact: "0:1 !1" })
    expect(al?.texts.get(2)).toBe("D Ärde")
    expect(al?.profiles).toEqual(["a", "b"])
  })

  it("is refused when the text has changed since", async () => {
    const { parseDraftAlignment } = await import("./drafts")
    const sum = await hash("1:1:Am Aafang het Gott\n1:2:D Ärde (old)")
    expect(await parseDraftAlignment(md, `# text ${sum}\n1\t0:1\t\ta\n`)).toBeNull()
    expect(await parseDraftAlignment(md, "1\t0:1\t\ta\n")).toBeNull()
  })
})

describe("a draft's poetry", () => {
  it("cuts a verse into lines, punctuation that opens a line going with it", async () => {
    const { cutLines } = await import("./drafts")
    expect(cutLines("E Psalm vom David. Der HERR isch my Hirt, mir fählt nüüt.", [{ at: 4, level: 1 }, { at: 9, level: 2 }])).toEqual({
      before: "E Psalm vom David.",
      lines: [
        { text: "Der HERR isch my Hirt,", level: 1 },
        { text: "mir fählt nüüt.", level: 2 },
      ],
    })
    expect(cutLines("Er seit: „Gang!“", [{ at: 0, level: 1 }, { at: 2, level: 2 }]).lines.map((l) => l.text)).toEqual(["Er seit:", "„Gang!“"])
  })

  it("places lines by the alignment and the clause units", async () => {
    const { poetryLayout, parseUnits } = await import("./drafts")
    // "Der HERR isch my Hirt, mir fählt nüüt." — content 0 (HERR) → 1, 1 (Hirt) → 4, 2 → 6 (fählt); fn 0 → 3.
    const align = {
      verses: new Map([[1, { compact: "0:1 1:4 2:6", fn: "0:3" }]]),
      texts: new Map([[1, "Der HERR isch my Hirt, mir fählt nüüt."]]),
      profiles: ["b"],
    }
    const keys = { "PSA 23:1": ["190230010011", "190230010021", "190230010031"] }
    const fn = { "PSA 23:1": ["190230010041"] }
    const units = parseUnits("23:1\t190230010011-190230010022:0-4 190230010031-190230010042:5-7\n")
    const lines: Array<[string, number, string]> = [
      ["190230010011", 1, "word"], // HERR at 1, moved back over the unlinked "Der"
      ["190230010031", 2, "clause"], // the clause's unit begins at 5 ("mir")
    ]
    expect(poetryLayout(lines, 23, keys, fn, "PSA", align, units).get(1)).toEqual([
      { at: 0, level: 1 },
      { at: 5, level: 2 },
    ])
  })

  it("moves lines to where a line can begin, in order", async () => {
    const { lineStarts, snapLines } = await import("./drafts")
    // Psalm 23:2 in Bernese: the lines found at "la" (6) and "füert" (12).
    const text = "Uf grüene Weide lat er mi la lige, a ds stille Wasser füert er mi."
    const starts = lineStarts(text, new Map([["a", 0], ["b", 8]]))
    expect(starts).toEqual([0, 8])
    expect(snapLines([{ at: 6, level: 1 }, { at: 12, level: 2 }], starts)).toEqual([
      { at: 0, level: 1 },
      { at: 8, level: 2 },
    ])
    // 23:1: found at "Hirt" (8) and "nüüt" (11); begins at 4 and 9.
    const v1 = "E Psalm vom David. Der HERR isch my Hirt, mir fählt nüüt."
    expect(snapLines([{ at: 8, level: 1 }, { at: 11, level: 2 }], lineStarts(v1))).toEqual([
      { at: 4, level: 1 },
      { at: 9, level: 2 },
    ])
  })

  it("renders one paragraph a line, prose where there are none", async () => {
    const parsed = parseDraftChapter("# T\n## H\n23:1\tE Psalm. Der HERR isch my Hirt, mir fählt nüüt.\n23:2\tProsa.\n")
    const layout = new Map([[1, [{ at: 2, level: 1 }, { at: 7, level: 2 }]]])
    const usj = draftChapterToUsj("PSA", 23, parsed, layout) as { content: Array<{ marker: string; content?: unknown[] }> }
    expect(usj.content.filter((c) => c.marker !== "id" && c.marker !== "c").map((c) => [c.marker, JSON.stringify(c.content)])).toEqual([
      ["s1", '["H"]'],
      ["p", '[{"type":"verse","marker":"v","number":"1"},"E Psalm."]'],
      ["q1", '["Der HERR isch my Hirt,"]'],
      ["q2", '["mir fählt nüüt."]'],
      ["p", '[{"type":"verse","marker":"v","number":"2"},"Prosa."]'],
    ])
  })
})

describe("a draft's notes", () => {
  it("are read with their Markdown", async () => {
    const { parseDraftNotes } = await import("./drafts")
    expect(parseDraftNotes("# notes: verse, kind, anchor token, text\n# text abc\n22:2\tT\t7\tOrdret: *yᵊḥîdᵊkā*.\n\n")).toEqual([
      { verse: "22:2", kind: "T", html: "<p>Ordret: <em>yᵊḥîdᵊkā</em>.</p>" },
    ])
  })
})
