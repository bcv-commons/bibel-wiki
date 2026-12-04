import { describe, expect, it } from "vitest"
import { pickDefaultTextSource, type LanguageOverlap } from "./default-text-source"

const priority = ["pkf", "helloao", "dbt", "openbible", "ebible", "crosswire", "door43", "inscript"]
const none = () => null

describe("pickDefaultTextSource", () => {
  it("takes the highest-priority source across all clusters", () => {
    const o: LanguageOverlap = {
      priority,
      entries: { "spa:nt": [{ ids: ["d:SPNR02", "h:spa_r09"] }, { ids: ["d:SPAERV"], likely: "x" }] },
    }
    expect(pickDefaultTextSource(o, "spa", "nt", none)).toEqual({ provider: "helloao", id: "spa_r09" })
  })
  it("PKF wins and carries no id", () => {
    const o: LanguageOverlap = { priority, entries: { "aai:nt": [{ ids: ["d:AAIWBT", "h:aai_wbt", "p:AAIPKF"] }] } }
    expect(pickDefaultTextSource(o, "aai", "nt", none)).toEqual({ provider: "pkf" })
  })
  it("skips a helloAO excerpt for a whole testament from a lower-priority source", () => {
    const o: LanguageOverlap = { priority, entries: { "ahr:nt": [{ ids: ["d:AHRDPI"] }, { ids: ["h:ahr_mm"] }] } }
    const books = (id: string) => (id === "ahr_mm" ? 2 : null)
    expect(pickDefaultTextSource(o, "ahr", "nt", books)).toEqual({ provider: "dbt", id: "AHRDPI" })
  })
  it("keeps a small helloAO translation when nothing else exists", () => {
    const o: LanguageOverlap = { priority, entries: { "xyz:nt": [{ ids: ["h:xyz_a"] }] } }
    expect(pickDefaultTextSource(o, "xyz", "nt", () => 3)).toEqual({ provider: "helloao", id: "xyz_a" })
  })
  it("uses DBT ids verbatim", () => {
    const o: LanguageOverlap = { priority, entries: { "nor:nt": [{ ids: ["d:NORNBS"] }] } }
    expect(pickDefaultTextSource(o, "nor", "nt", none)).toEqual({ provider: "dbt", id: "NORNBS" })
  })
  it("null when the language has nothing, or only sources without a direct provider", () => {
    expect(pickDefaultTextSource(null, "eng", "nt", none)).toBeNull()
    expect(pickDefaultTextSource({ priority, entries: {} }, "eng", "nt", none)).toBeNull()
    const o: LanguageOverlap = { priority, entries: { "abc:nt": [{ ids: ["e:abcx"] }] } }
    expect(pickDefaultTextSource(o, "abc", "nt", none)).toBeNull()
  })
})
