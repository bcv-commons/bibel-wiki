import { loadSitesConfig } from "../lib/data/sites-build"
import { loadAllTemplates, loadMarkdownContent } from "../lib/bw/template-utils"
import { buildChapterStoryIndex, type StorySource } from "../lib/bw/chapter-stories"

/** Chapter → story index for the reader (src/lib/bw/chapter-stories.ts). */
export function GET() {
  // The default templates first, then the others (shown on some addresses).
  const { defaultTemplates, allTemplates } = loadSitesConfig()
  const order = [...defaultTemplates, ...allTemplates.filter((t) => !defaultTemplates.includes(t))]
  const stories: StorySource[] = []
  for (const t of Object.values(loadAllTemplates())) {
    if (!order.includes(t.name)) continue
    for (const c of t.categories) {
      for (const s of c.stories) {
        const markdown = loadMarkdownContent(t.name, c.id, s.id)
        if (markdown) stories.push({ template: t.name, category: c.id, story: s.id, markdown })
      }
    }
  }
  return new Response(JSON.stringify(buildChapterStoryIndex(order, stories)), {
    headers: { "Content-Type": "application/json" },
  })
}
