import { describe, expect, it } from "vitest"
import { neighbourChapter } from "./reader-audio"
import { clampSeek, nextPlaybackRate } from "../../stores/audio-store"

const books = [
  { bookCode: "MAT", name: "Matthew", chapters: 28 },
  { bookCode: "MRK", name: "Mark", chapters: 16 },
  { bookCode: "LUK", name: "Luke", chapters: 24 },
]

describe("neighbourChapter", () => {
  it("moves within a book", () => {
    expect(neighbourChapter(books, { book: "MRK", chapter: 3 }, 1)).toEqual({ book: "MRK", chapter: 4 })
    expect(neighbourChapter(books, { book: "MRK", chapter: 3 }, -1)).toEqual({ book: "MRK", chapter: 2 })
  })
  it("crosses into the next and the previous book", () => {
    expect(neighbourChapter(books, { book: "MRK", chapter: 16 }, 1)).toEqual({ book: "LUK", chapter: 1 })
    expect(neighbourChapter(books, { book: "MRK", chapter: 1 }, -1)).toEqual({ book: "MAT", chapter: 28 })
  })
  it("stops at both ends, and for a book it does not know", () => {
    expect(neighbourChapter(books, { book: "LUK", chapter: 24 }, 1)).toBeNull()
    expect(neighbourChapter(books, { book: "MAT", chapter: 1 }, -1)).toBeNull()
    expect(neighbourChapter(books, { book: "REV", chapter: 1 }, 1)).toBeNull()
  })
})

describe("audio store helpers", () => {
  it("keeps a seek inside the file", () => {
    expect(clampSeek(-5, 100)).toBe(0)
    expect(clampSeek(120, 100)).toBe(100)
    expect(clampSeek(40, 100)).toBe(40)
    expect(clampSeek(40, NaN)).toBe(40)
  })
  it("cycles through the speeds", () => {
    expect(nextPlaybackRate(1)).toBe(1.25)
    expect(nextPlaybackRate(2)).toBe(0.75)
    expect(nextPlaybackRate(3)).toBe(0.75)
  })
})
