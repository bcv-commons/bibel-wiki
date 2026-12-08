import { describe, it, expect } from "vitest"
import { languageForTag, pickSuggestions, type SuggestionData } from "./suggested-languages"

const name = (n: string): [string, string] => [n, n]
const data: SuggestionData = {
  tags: { ky: "kir", ru: "rus", en: "eng", fa: "pes", "fa-AF": "prs", de: "deu", fr: "fra", es: "spa" },
  countries: {
    KG: ["kir", "rus"],
    AF: ["prs", "pbt", "haz", "uzn", "tuk", "eng"],
  },
  regions: { KG: "cas" },
  regionNames: { cas: { en: "Central Asia" } },
  templateOnly: { kir: ["cas-video"], prs: ["cas-video"] },
  fallback: { prs: "pes" },
  names: Object.fromEntries(
    ["kir", "rus", "eng", "pes", "prs", "deu", "fra", "spa", "pbt", "haz", "uzn", "tuk"].map((i) => [i, name(i)]),
  ),
}

describe("languageForTag", () => {
  it("reads the language of a browser tag, using the country when it matters", () => {
    expect(languageForTag(data, "ky-KG")).toBe("kir")
    expect(languageForTag(data, "EN-us")).toBe("eng")
    expect(languageForTag(data, "fa")).toBe("pes")
    expect(languageForTag(data, "fa-AF")).toBe("prs")
    expect(languageForTag(data, "zh-Hant-TW")).toBeNull()
  })
})

describe("pickSuggestions", () => {
  it("puts the browser's languages first, then the country's, without repeats", () => {
    expect(pickSuggestions(data, ["ru-RU", "en"], "KG")).toEqual(["rus", "eng", "kir"])
  })

  it("limits each source", () => {
    expect(pickSuggestions(data, ["de", "fr", "es", "en"], "AF")).toEqual([
      "deu", "fra", "spa", "prs", "pbt", "haz", "uzn", "tuk",
    ])
  })

  it("works with no country, an unknown country and unknown tags", () => {
    expect(pickSuggestions(data, ["en-GB"], null)).toEqual(["eng"])
    expect(pickSuggestions(data, ["xx"], "ZZ")).toEqual([])
  })

  it("leaves out a language whose only collection the address does not show", () => {
    expect(pickSuggestions(data, ["ky"], "KG", null, ["John", "OBS"])).toEqual(["rus"])
    expect(pickSuggestions(data, ["ky"], "KG", null, ["John", "cas-video"])).toEqual(["kir", "rus"])
    // ...or its stand-in with Bible text, when it has one.
    expect(pickSuggestions(data, ["fa-AF"], null, null, ["John"])).toEqual(["pes"])
    expect(pickSuggestions(data, ["fa-AF"], null, null, ["cas-video"])).toEqual(["prs"])
  })

  it("keeps to an address's languages", () => {
    expect(pickSuggestions(data, ["de", "ru"], "KG", ["kir", "eng", "prs"])).toEqual(["kir"])
  })
})
