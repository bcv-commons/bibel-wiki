import { describe, expect, it } from "vitest"
import { musicalAudioUrl, musicalPageUrl } from "./musical-bible"
import { sungChoice } from "./singing-bible"
import { SUNG_SOURCES, sungSources } from "./sung"

describe("who sings the chapter", () => {
  const ids = (iso: string, book: string, ch: number) => sungSources(iso, book, ch, true).map((s) => s.id)
  it("offers both in English, one elsewhere, none where it isn't sung", () => {
    expect(ids("eng", "JHN", 3)).toEqual(["singing", "musical"])
    expect(ids("spa", "JHN", 3)).toEqual(["singing"])
    expect(ids("ron", "MAT", 3)).toEqual([])
    expect(ids("eng", "JHN", 22)).toEqual([])
  })
  it("shows visitors only what is switched on", () => {
    expect(sungSources("eng", "JHN", 3, false)).toEqual(SUNG_SOURCES.filter((s) => s.enabled && s.options("eng", "JHN", 3)))
  })
})

describe("the Musical Bible", () => {
  it("has Bible Hub's own names for the recordings", () => {
    const file = (book: string, ch: number) => musicalAudioUrl("eng", book, ch)?.split("/").pop()
    expect(musicalAudioUrl("eng", "JHN", 3)).toBe("https://openbible.com/audio/bsb_musical/BSB_43_Jhn_003_M.mp3")
    expect(file("1SA", 1)).toBe("BSB_09_1Sa_001_M.mp3")
    expect(file("TIT", 2)).toBe("BSB_56_Tts_002_M.mp3")
    expect(file("PSA", 119)).toBe("BSB_19_Psa_119_M.mp3")
    expect(musicalAudioUrl("spa", "JHN", 3)).toBeNull()
  })
  it("links to the chapter's page", () => {
    expect(musicalPageUrl("eng", "1JN", 4)).toBe("https://biblehub.com/audio/1_john/4?version=BSB&voice=musical")
    expect(musicalPageUrl("eng", "SNG", 1)).toBe("https://biblehub.com/audio/songs/1?version=BSB&voice=musical")
  })
  it("has nothing to choose", () => {
    const s = SUNG_SOURCES.find((x) => x.id === "musical")!
    expect(sungChoice(s.options("eng", "JHN", 3)!, { style: "jazz", voice: "male" })).toEqual({ style: "", voice: "" })
  })
})
