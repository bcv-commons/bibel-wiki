import { afterEach, describe, expect, it, vi } from "vitest"
import { $sungChapters, FIN38_MUS, cdnSungAudioUrl, loadCdnSungTiming, loadSungChapters, sungTiming } from "./sung-cdn"
import { sungSources } from "./sung"

const answer = (body: unknown, ok = true) => vi.fn(async () => ({ ok, json: async () => body }) as Response)
afterEach(() => vi.unstubAllGlobals())

describe("John sung in Finnish", () => {
  it("shows what the edition's own list has, and asks again when that failed", async () => {
    vi.stubGlobal("fetch", answer(null, false))
    await loadSungChapters("fin")
    expect(sungSources("fin", "JHN", 3, false)).toEqual([])

    const list = answer({ books: { JHN: [1, 2, 3, 14] } })
    vi.stubGlobal("fetch", list)
    await loadSungChapters("fin")
    await loadSungChapters("fin")
    expect(list).toHaveBeenCalledTimes(1)
    expect(sungSources("fin", "JHN", 3, false).map((s) => s.id)).toEqual(["FIN38_MUS"])
    expect(sungSources("fin", "JHN", 12, false)).toEqual([])
    expect(sungSources("fin", "MAT", 3, false)).toEqual([])
    expect(sungSources("eng", "JHN", 3, false).map((s) => s.id)).not.toContain("FIN38_MUS")
  })
  it("has the files' addresses, and none for a chapter not in the list", async () => {
    $sungChapters.set({ FIN38_MUS: { JHN: [3] } })
    expect(cdnSungAudioUrl(FIN38_MUS, "fin", "JHN", 3)).toMatch(/\/audio\/fin\/FIN38_MUS\/JHN\/JHN_003\.mp3$/)
    expect(cdnSungAudioUrl(FIN38_MUS, "fin", "JHN", 12)).toBeNull()
    const f = answer({ pos: [10] })
    vi.stubGlobal("fetch", f)
    expect(await loadCdnSungTiming(FIN38_MUS, "fin", "JHN", 12)).toBeNull()
    expect(f).not.toHaveBeenCalled()
    await loadCdnSungTiming(FIN38_MUS, "fin", "JHN", 3)
    expect(f).toHaveBeenCalledWith(expect.stringMatching(/\/align\/nt\/fin\/FIN38_MUS\/JHN\/JHN_003_FIN38_MUSN1DA_timing\.json$/))
  })
})

describe("sungTiming", () => {
  it("skips the verses this text does not have; the last runs to the end", () => {
    expect(sungTiming({ pos: [10, 20, 37, 52, 52, 61], omitted: [4] })).toEqual({
      1: [10, 20], 2: [20, 37], 3: [37, 52], 5: [52, 61], 6: [61, Infinity],
    })
    expect(sungTiming({})).toBeNull()
  })
})
