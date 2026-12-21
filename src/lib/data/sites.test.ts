import { describe, expect, it } from "vitest"
import { expandSites, siteRedirects } from "./sites-build"
import { allowedTemplatesFor, pickSite, siteRedirect } from "./site-resolve"

const TEMPLATES = ["DBS", "John", "OBS", "TGS", "cas-video"]
const config = expandSites(
  {
    default: { templates: ["John", "TGS", "OBS", "DBS"] },
    regions: { host: "{code}.bibel.wiki" },
    site: [
      { hosts: ["cas.bibel.wiki"], region: "cas", templates: ["John", "TGS", "OBS", "DBS", "cas-video"] },
      { hosts: ["CAS.injil.tv"], region: "cas", templates: ["cas-video"], stories_only: true },
      { hosts: ["pwa.bibel.wiki"], level: 2 },
      { hosts: ["laulettu.bibel.wiki"], templates: ["John"], stories_only: true, languages: ["fin"], title: "Raamattu laulettuna", sung: true },
    ],
  },
  TEMPLATES,
  ["cas", "mx"],
  (t) => (t === "cas-video" ? ["eng", "kir", "prs"] : []),
)

describe("sites", () => {
  it("expands regions without overriding listed addresses", () => {
    expect(pickSite(config, "cas.bibel.wiki")?.templates).toContain("cas-video")
    expect(pickSite(config, "mx.bibel.wiki")).toEqual({ hosts: ["mx.bibel.wiki"], region: "mx", templates: config.defaultTemplates })
    expect(pickSite(config, "Cas.Injil.TV")?.storiesOnly).toBe(true)
    expect(pickSite(config, "bibel.wiki")).toBeNull()
    expect(allowedTemplatesFor(config, null)).not.toContain("cas-video")
    expect(pickSite(config, "pwa.bibel.wiki")?.level).toBe(2)
  })

  it("opens a one-language address on that language's stories", () => {
    const fin = pickSite(config, "laulettu.bibel.wiki")
    expect(fin).toMatchObject({ languages: ["fin"], sung: true, title: "Raamattu laulettuna" })
    expect(siteRedirect(config, fin, "/")).toBe("/fin/John/")
    expect(siteRedirect(config, fin, "/l/John/01/03/")).toBe("/fin/John/01/03/")
    expect(siteRedirect(config, fin, "/eng/John/")).toBe("/")
    expect(siteRedirect(config, fin, "/fin/b/jhn/3")).toBe("/fin/John/")
    expect(siteRedirect(config, fin, "/fin/John/01/03/")).toBeNull()
    expect(siteRedirects(config, ["eng"])).toContain("https://laulettu.bibel.wiki/  /fin/John/  302!")
    expect(siteRedirect(config, pickSite(config, "cas.injil.tv"), "/")).toBeNull()
  })

  it("rejects mistakes", () => {
    expect(() => expandSites({ site: [{ hosts: ["a.b"], theme: "nope" }] }, TEMPLATES, [])).toThrow(/site-themes\/nope/)
    expect(() => expandSites({ site: [{ hosts: ["a.b"], templates: ["Nope"] }] }, TEMPLATES, [])).toThrow(/Nope/)
    expect(() => expandSites({ site: [{ hosts: ["a.b"], templates: ["OBS", "John"], stories_only: true }] }, TEMPLATES, [])).toThrow(/exactly one/)
    expect(() => expandSites({ site: [{ hosts: ["a.b"], region: "zz" }] }, TEMPLATES, [])).toThrow(/zz/)
  })

  it("sends hidden templates and, when stories-only, the Bible away", () => {
    const main = pickSite(config, "bibel.wiki")
    expect(siteRedirect(config, main, "/eng/cas-video/01/01/")).toBe("/eng/")
    expect(siteRedirect(config, main, "/l/cas-video/")).toBe("/")
    expect(siteRedirect(config, main, "/eng/OBS/01/")).toBeNull()
    expect(siteRedirect(config, main, "/eng/b/jhn/3")).toBeNull()
    const injil = pickSite(config, "cas.injil.tv")
    expect(siteRedirect(config, injil, "/kir/obs/01/")).toBe("/kir/cas-video/")
    expect(siteRedirect(config, injil, "/kir/b/jhn/3")).toBe("/kir/cas-video/")
    expect(siteRedirect(config, injil, "/kir/")).toBe("/kir/cas-video/")
    expect(siteRedirect(config, injil, "/kir/cas-video/01/02/")).toBeNull()
    expect(siteRedirect(config, injil, "/r/cas/")).toBeNull()
    expect(pickSite(config, "cas.injil.tv")?.languages).toEqual(["eng", "kir", "prs"])
    expect(siteRedirect(config, injil, "/uzb/cas-video/")).toBe("/")
    expect(pickSite(config, "cas.bibel.wiki")?.languages).toBeUndefined()
  })

  it("writes Netlify host rules", () => {
    const r = siteRedirects(config, ["eng"])
    expect(r).toContain("https://cas.bibel.wiki/  /r/cas/  200!")
    expect(r).toContain("https://mx.bibel.wiki/  /r/mx/  200!")
    expect(r).toContain("https://cas.injil.tv/eng/  /l/cas-video/?lang=eng  200!")
    expect(r).toContain("https://cas.injil.tv/:iso/obs/*  /:iso/cas-video/  302!")
    expect(r).not.toContain("https://cas.bibel.wiki/:iso/b")
  })
})
