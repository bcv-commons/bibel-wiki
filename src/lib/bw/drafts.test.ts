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
