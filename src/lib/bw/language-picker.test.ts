import { describe, expect, it } from "vitest"
import { searchLanguages } from "./language-match"
import { pathWithinLanguage } from "./language-switch"
import type { PickerLanguage } from "./language-list"

const L = (iso: string, name: string, vernacular = name, pkf = false): PickerLanguage => ({
  iso, name, vernacular, pkf, study: false,
})
const all = [
  L("eng", "English"),
  L("jam", "Jamaican Creole English", "Patwa"),
  L("spa", "Spanish", "Español"),
  L("ssp", "Spanish Sign Language"),
  L("jpn", "Japanese", "日本語"),
  L("arb", "Arabic, Standard", "العربية"),
  L("aao", "Arabic, Algerian Saharan", "Arabic", true),
  L("jra", "Jarai", "Jarai", true),
]
const find = (q: string) => searchLanguages(all, q, new Set(["eng", "spa", "arb"])).map((l) => l.iso)

describe("searchLanguages", () => {
  it("finds by native name, English name and code", () => {
    expect(find("日本")).toEqual(["jpn"])
    expect(find("japanese")).toEqual(["jpn"])
    expect(find("jpn")).toEqual(["jpn"])
  })
  it("ignores accents, capitals and outer spaces", () => {
    expect(find(" ESPANOL ")).toEqual(["spa"])
  })
  it("puts the whole name first, then beginnings, then later words", () => {
    expect(find("english")).toEqual(["eng", "jam"])
    expect(find("spanish")).toEqual(["spa", "ssp"])
  })
  it("answers from the first letter, and nothing for nothing", () => {
    expect(find("j").slice(0, 3).sort()).toEqual(["jam", "jpn", "jra"])
    expect(find("  ")).toEqual([])
    expect(find("qqq")).toEqual([])
  })
})

describe("pathWithinLanguage", () => {
  it("keeps the page when the language changes", () => {
    expect(pathWithinLanguage("/eng/b/jhn/3")).toBe("b/jhn/3")
    expect(pathWithinLanguage("/cmn-x-draft/OBS/1")).toBe("OBS/1")
    expect(pathWithinLanguage("/l/OBS/1")).toBe("OBS/1")
    expect(pathWithinLanguage("/OBS/1")).toBe("OBS/1")
    expect(pathWithinLanguage("/eng")).toBe("")
  })
  it("has none on pages without a language", () => {
    for (const p of ["/", "/r/mx/", "/settings/notes"]) expect(pathWithinLanguage(p)).toBeNull()
  })
  it("stays in the one template of a one-template address", () => {
    expect(pathWithinLanguage("/", "OBS")).toBe("OBS")
    expect(pathWithinLanguage("/fra/", "OBS")).toBe("OBS")
  })
})
