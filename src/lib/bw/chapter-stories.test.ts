import { describe, expect, it } from "vitest"
import { buildChapterStoryIndex, chapterCounts, chapterStoryPath } from "./chapter-stories"

describe("chapter-stories", () => {
  it("counts markers per chapter, whole-chapter refs included", () => {
    const c = chapterCounts("[[ref:JHN 3:1]] x [[ref:JHN 3:2-4]] [[ref:EXO 17]] [[ref:...]] [[ref:]]")
    expect(Object.fromEntries(c)).toEqual({ "JHN 3": 2, "EXO 17": 1 })
  })

  it("prefers the template order, then the story citing the chapter most", () => {
    const idx = buildChapterStoryIndex(
      ["John", "OBS"],
      [
        { template: "OBS", category: "01", story: "05", markdown: "[[ref:JHN 3:1]] [[ref:GEN 1:1]]" },
        { template: "John", category: "01", story: "03", markdown: "[[ref:JHN 3:1]]" },
        { template: "John", category: "01", story: "04", markdown: "[[ref:JHN 3:5]] [[ref:JHN 3:6]]" },
        { template: "test", category: "01", story: "01", markdown: "[[ref:LUK 1:1]]" },
      ],
    )
    expect(idx).toEqual({ "GEN 1": "OBS/01/05/", "JHN 3": "John/01/04/" })
    expect(chapterStoryPath(idx, "spa", "jhn", 3)).toBe("/spa/John/01/04/")
    expect(chapterStoryPath(idx, "spa", "jhn", 4)).toBeNull()
  })
})
