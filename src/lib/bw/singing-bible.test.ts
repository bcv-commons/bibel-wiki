import { describe, expect, it } from "vitest"
import { SUNG, singingBibleUrl, sungAudioUrl, sungChoice, sungOptions } from "./singing-bible"

describe("singingBibleUrl", () => {
  it("links English chapters to their chapter page", () => {
    expect(singingBibleUrl("eng", "PSA", 23)).toBe("https://thesinging.bible/bible/psalms/23")
    expect(singingBibleUrl("eng", "1JN", 4)).toBe("https://thesinging.bible/bible/1-john/4")
    expect(singingBibleUrl("eng", "SNG", 2)).toBe("https://thesinging.bible/bible/song-of-solomon/2")
  })
  it("asks for Spanish with a style, which it needs to read lang", () => {
    expect(singingBibleUrl("spa", "JHN", 3)).toBe("https://thesinging.bible/bible/john/3?lang=es&style=alabanza")
  })
  it("links Romanian only for John, through the player's hash", () => {
    expect(singingBibleUrl("ron", "JHN", 3)).toBe("https://thesinging.bible/#rom/male/adult/contemporary-pop/43-john/3")
    expect(singingBibleUrl("ron", "MAT", 1)).toBeNull()
  })
  it("is null for other languages, unknown books and bad chapters", () => {
    expect(singingBibleUrl("fra", "JHN", 3)).toBeNull()
    expect(singingBibleUrl("eng", "TOB", 1)).toBeNull()
    expect(singingBibleUrl("eng", "JHN", 0)).toBeNull()
  })
})

describe("the chapters sung", () => {
  const male = (style: string) => ({ style, voice: "male" as const })
  it("has the recording of a chapter", () => {
    expect(sungAudioUrl("eng", "JHN", 3, male("country"))).toBe("https://audio.thesinging.bible/sbe/male/adult/country/43-john/003.mp3")
    expect(sungAudioUrl("spa", "1JN", 4, { style: "alabanza", voice: "female" })).toBe("https://audio.thesinging.bible/rv9/female/adult/alabanza/62-1-john/004.mp3")
    expect(sungAudioUrl("ron", "JHN", 21, male("contemporary-pop"))).toBe("https://audio.thesinging.bible/rom/male/adult/contemporary-pop/43-john/021.mp3")
    expect(sungAudioUrl("eng", "PSA", 119, male("childrens-choir"))).toBe("https://audio.thesinging.bible/sbe/male/child/childrens-choir/19-psalms/119.mp3")
  })
  it("offers nothing where there is no song", () => {
    for (const [iso, book, ch] of [["fra", "JHN", 3], ["ron", "MAT", 1], ["eng", "TOB", 1], ["eng", "JHN", 0], ["spa", "JOL", 4], ["eng", "JHN", 22], ["constructor", "JHN", 1]] as const)
      expect(sungOptions(iso, book, ch)).toBeNull()
    expect(sungOptions("eng", "MAL", 4)?.id).toBe("sbe")
  })
  it("starts with Country and Alabanza, and mends a saved choice", () => {
    expect(sungChoice(SUNG.eng)).toEqual(male("country"))
    expect(sungChoice(SUNG.spa)).toEqual(male("alabanza"))
    expect(sungChoice(SUNG.eng, { style: "gone", voice: "female" })).toEqual({ style: "country", voice: "female" })
    expect(SUNG.eng.styles).toHaveLength(20)
  })
  it("links to the style and voice chosen", () => {
    expect(singingBibleUrl("eng", "JHN", 3, male("jazz"))).toBe("https://thesinging.bible/bible/john/3?style=jazz&voice=male")
    expect(singingBibleUrl("spa", "JHN", 3, male("alabanza"))).toBe("https://thesinging.bible/bible/john/3?lang=es&style=alabanza&voice=male")
  })
})
