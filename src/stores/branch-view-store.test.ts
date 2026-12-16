import { beforeEach, describe, expect, it, vi } from "vitest"

/** A browser with just enough history for the pane switch. */
function browser(path: string) {
  const steps: Array<{ state: any; path: string }> = [{ state: { index: 4 }, path }]
  const win: any = new EventTarget()
  win.location = { get pathname() { return steps.at(-1)!.path.split("?")[0] }, search: "?sung=1" }
  win.history = {
    get state() { return steps.at(-1)!.state },
    pushState: (state: any, _: string, p: string) => steps.push({ state, path: p }),
    back: vi.fn(() => {
      steps.pop()
      win.dispatchEvent(Object.assign(new Event("popstate"), { state: steps.at(-1)!.state }))
    }),
  }
  const store = () => { const m = new Map(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => m.set(k, v), removeItem: (k: string) => m.delete(k) } }
  vi.stubGlobal("window", win)
  vi.stubGlobal("localStorage", store())
  vi.stubGlobal("sessionStorage", store())
  vi.stubGlobal("document", { getElementById: () => ({ dataset: { iso: "eng" } }) })
  return { steps, win }
}

describe("Stories as a step in the history", () => {
  beforeEach(() => vi.resetModules())
  it("goes to Stories and back to the chapter, without the router", async () => {
    const { steps, win } = browser("/eng/b/jhn/3")
    const m = await import("./branch-view-store")
    win.addEventListener("popstate", (e: Event) => win.__bwPopstate?.(e)) // BaseLayout's head
    m.initStoriesHistory()
    const router = vi.fn()
    win.addEventListener("popstate", router)
    m.enterStories()
    expect(steps.at(-1)).toMatchObject({ path: "/eng/?sung=1", state: { index: 5, bwStories: true } })
    m.enterStories() // already there: no second step
    expect(steps).toHaveLength(2)
    expect(m.leaveStories()).toBe(true)
    expect(m.$activePane.get().pane).toBe("bible")
    expect(router).not.toHaveBeenCalled()
    expect(m.leaveStories()).toBe(false)
  })
  it("knows the chapter of this language only", async () => {
    browser("/eng/")
    const m = await import("./branch-view-store")
    m.rememberStoriesReturn("/eng/b/jhn/3", "John 3")
    expect(m.storiesReturn()?.label).toBe("John 3")
    m.rememberStoriesReturn("/fra/b/jhn/3", "Jean 3")
    expect(m.storiesReturn()).toBeNull()
  })
})
