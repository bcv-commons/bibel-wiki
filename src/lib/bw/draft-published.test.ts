import { describe, it, expect } from "vitest"
import { usfmReferenceLines } from "./draft-published"

describe("usfmReferenceLines", () => {
  it("marks a paragraph of nothing but cross-references as a line of references", () => {
    const usfm = [
      "\\c 1",
      "\\p \\v 1 Was de Herr gesaht hat. \\v 2 „Mach dich uf de Wääch.“",
      "\\b ",
      "\\m 1: \\xt 2Keen 14,25\\xt* * 2: \\xt Nah 2-3\\xt*",
      "\\m 43b-45: \\xt Mt 17,22-23\\xt* * 8,1a: \\xt Apg 1,8\\xt*",
      "\\m \\xt Apg 10,11\\xt* * 58: \\xt 3Mo 24,16\\xt*"
    ].join("\n")
    const out = usfmReferenceLines(usfm).split("\n")
    expect(out.slice(0, 3)).toEqual(usfm.split("\n").slice(0, 3))
    expect(out[3]).toBe("\\r 1: \\xt 2Keen 14,25\\xt* * 2: \\xt Nah 2-3\\xt*")
    expect(out[4].startsWith("\\r 43b-45:")).toBe(true)
    expect(out[5].startsWith("\\r \\xt Apg")).toBe(true)
  })

  it("leaves verse text alone, also when it holds a reference", () => {
    const usfm = [
      "\\m \\v 1 „Wann ich Israel häle (\\xt Hos 6,11\\xt*).",
      "\\p \\v 2 See \\xt Gen 1,1\\xt* and 3: also",
      "\\m 1: no reference here"
    ].join("\n")
    expect(usfmReferenceLines(usfm)).toBe(usfm)
  })
})
