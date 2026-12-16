import { afterEach, describe, expect, it, vi } from "vitest"
import { fetchText } from "./fetch-text"

afterEach(() => vi.unstubAllGlobals())

const hangs = (_: string, o: RequestInit) =>
  new Promise<Response>((_res, rej) => o.signal!.addEventListener("abort", () => rej(new Error("aborted"))))

describe("fetchText", () => {
  it("asks again when a server doesn't answer", async () => {
    const f = vi.fn().mockImplementationOnce(hangs).mockResolvedValueOnce(new Response("ok"))
    vi.stubGlobal("fetch", f)
    expect(await (await fetchText("https://x.test/a", 20)).text()).toBe("ok")
    expect(f).toHaveBeenCalledTimes(2)
  })
  it("gives up after the second time", async () => {
    const f = vi.fn(hangs)
    vi.stubGlobal("fetch", f)
    await expect(fetchText("https://x.test/a", 20)).rejects.toThrow()
    expect(f).toHaveBeenCalledTimes(2)
  })
  it("takes an answer as it is, also a 404", async () => {
    const f = vi.fn().mockResolvedValue(new Response("", { status: 404 }))
    vi.stubGlobal("fetch", f)
    expect((await fetchText("https://x.test/a")).status).toBe(404)
    expect(f).toHaveBeenCalledTimes(1)
  })
})
