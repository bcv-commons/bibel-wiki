import { useState, useEffect, useRef, useCallback } from "react"
import { currentAllowedTemplates, isTemplateAllowed } from "../../lib/data/site-resolve"
import { useStore } from "@nanostores/react"
import { $selectedIso, initIsoFromUrl } from "../../stores/iso-store"
import { $activePane, enterStories, leaveStories, showBible, showStory } from "../../stores/branch-view-store"
import { getUILevel, type UILevel } from "../../stores/ui-level-store"
import { loadReaderCatalog } from "../../lib/reader/readerCatalog"
import { t as translate } from "../../lib/bw/ui-locales"
import { currentUiLang } from "../../stores/region-store"
import { shareCurrentPage } from "../../lib/bw/share"
import { isReaderPath } from "../../lib/reader/bible-url"
import { loadVernacularNav, vernacularLabel, type VernacularStrings } from "../../lib/bw/vernacular-ui"

export interface SidebarTreeNode {
  id: string
  label: { en: string; es: string }
  href?: string
  children?: SidebarTreeNode[]
}

export interface BibleBookEntry {
  code: string
  name: string
  nameEs: string
  chapters: number
  ot: boolean
}

interface Props {
  iso?: string
  storyTree?: SidebarTreeNode[]
  bibleBooks?: BibleBookEntry[]
}

const TOP_LEVEL_IDS = ["story", "bible"]

const STORAGE_EXPANDED = "nav_expanded"
const STORAGE_LAST_LOCATION = "nav_last_location"
const BIBLE_POS_KEY = "bw-last-position"

function findAncestorIds(
  nodes: SidebarTreeNode[],
  isActive: (href: string) => boolean,
): string[] {
  const ids: string[] = []
  function walk(node: SidebarTreeNode): boolean {
    const selfActive = node.href ? isActive(node.href) : false
    let childActive = false
    if (node.children) {
      for (const child of node.children) {
        if (walk(child)) childActive = true
      }
    }
    if (selfActive || childActive) {
      ids.push(node.id)
      return true
    }
    return false
  }
  for (const n of nodes) walk(n)
  return ids
}

function loadBiblePosition(): { book: string; chapter: number } | null {
  try {
    const raw = localStorage.getItem(BIBLE_POS_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (typeof parsed?.book === "string" && typeof parsed?.chapter === "number") return parsed
  } catch {}
  return null
}

// Exclusive-open: keep only the clicked id and remove siblings at the same level.
// `siblings` lists the ids that are mutually exclusive with `id`.
function exclusiveOpen(prev: Set<string>, id: string, siblings: string[]): Set<string> {
  const next = new Set(prev)
  const wasOpen = next.has(id)
  for (const s of siblings) {
    if (s === id) continue
    next.delete(s)
    for (const v of prev) {
      if (typeof v === "string" && (v.startsWith(s + "/") || v.startsWith(s + "-"))) next.delete(v)
    }
  }
  if (wasOpen) next.delete(id)
  else next.add(id)
  return next
}

export function AppSidebar({ iso: isoProp, storyTree: allStories, bibleBooks }: Props) {
  // Only the templates this address shows (config/sites.toml).
  const allowedTemplates = currentAllowedTemplates()
  const storyTree = allowedTemplates
    ? allStories?.filter((n) => isTemplateAllowed(allowedTemplates, n.id))
    : allStories
  const storeIso = useStore($selectedIso)
  const activePane = useStore($activePane)

  const [isOpen, setIsOpen] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [pathname, setPathname] = useState("")
  const [uiLevel, setUiLevel] = useState<UILevel>(1)

  // Track UI level (Simple/Standard/Study) from the gear toggle. Listen to the
  // window event because each island has its own store instance.
  useEffect(() => {
    setUiLevel(getUILevel())
    const onChange = (e: Event) => {
      const level = (e as CustomEvent).detail as UILevel
      setUiLevel(level)
      // Jump to the level's default landing for immediate feedback:
      // Simple → stories, Standard/Study → Bible.
      if (level === 1) showStory()
      else showBible()
    }
    window.addEventListener("ui-level-changed", onChange)
    return () => window.removeEventListener("ui-level-changed", onChange)
  }, [])
  const [activeBiblePos, setActiveBiblePos] = useState<{ book: string; chapter: number } | null>(null)
  const [localizedBookNames, setLocalizedBookNames] = useState<Map<string, string>>(new Map())
  const [availableBooks, setAvailableBooks] = useState<Set<string> | null>(null)
  // Each book's chapters as the Bible has them (a draft may have only some).
  const [availableChapters, setAvailableChapters] = useState<Map<string, number[]> | null>(null)
  const [shared, setShared] = useState(false)
  const [vern, setVern] = useState<VernacularStrings | null>(null)
  const sidebarRef = useRef<HTMLElement>(null)
  const catalogFetchedForIso = useRef<string>("")

  const iso = isoProp || storeIso || "eng"
  // UI chrome language follows the region's own configured language (per
  // region_config.toml — e.g. Mexico deployments default to Spanish) as the
  // baseline, not the content language currently being read — but the
  // CDN's 2026.07.18 release now ships real vernacular UI strings for a
  // handful of languages (see vernacular-ui.ts), which win over the region
  // default when this reading language has one and the concept has a
  // mapped equivalent.
  const lang = currentUiLang()
  // storyTree/SidebarTreeNode labels only ever ship en/es (see the source
  // `label: { en, es }` shape) — narrow for indexing; t()'s own fallback
  // logic handles any other region language for translate() calls above.
  const labelLang: "en" | "es" = lang === "es" ? "es" : "en"
  const tr = (k: string) => vernacularLabel(vern, `nav.${k}`, translate(lang, `nav.${k}`))
  const trReader = (k: string) => vernacularLabel(vern, `reader.${k}`, translate(lang, `reader.${k}`))

  useEffect(() => {
    setVern(null)
    loadVernacularNav(iso).then(setVern)
  }, [iso])
  const t = {
    nav: tr("navigation"),
    close: tr("closeMenu"),
    ot: tr("ot"),
    nt: tr("nt"),
  }

  const fullHref = useCallback(
    (href: string) => `/${iso}${href}`,
    [iso],
  )

  const isActiveFull = useCallback(
    (fullPath: string) => {
      const target = fullPath.replace(/\/$/, "")
      const here = pathname.replace(/\/$/, "")
      return here === target || here.startsWith(target + "/")
    },
    [pathname],
  )

  // Fetch localized book names from the catalog JSON
  useEffect(() => {
    if (catalogFetchedForIso.current === iso) return
    catalogFetchedForIso.current = iso

    function applyCatalog(catalog: { documents?: any[] }) {
      const names = new Map<string, string>()
      const codes = new Set<string>()
      const chapters = new Map<string, number[]>()
      for (const doc of catalog.documents ?? []) {
        if (doc.bookCode) {
          codes.add(doc.bookCode)
          if (doc.h) names.set(doc.bookCode, doc.h)
          const nums = Object.keys(doc.versesByChapters ?? {})
            .map((n) => parseInt(n, 10))
            .filter((n) => Number.isFinite(n))
            .sort((a, b) => a - b)
          if (nums.length) chapters.set(doc.bookCode, nums)
        }
      }
      if (codes.size > 0) setAvailableBooks(codes)
      setAvailableChapters(chapters.size > 0 ? chapters : null)
      if (names.size > 0) setLocalizedBookNames(names)
    }

    async function fetchCatalog() {
      try {
        applyCatalog(await loadReaderCatalog(iso))
      } catch {}
    }
    fetchCatalog()
  }, [iso])

  useEffect(() => {
    if (!isoProp) initIsoFromUrl()

    const currentPath = window.location.pathname
    setPathname(currentPath)

    let restoredExpanded = new Set<string>()
    try {
      const raw = localStorage.getItem(STORAGE_EXPANDED)
      if (raw) restoredExpanded = new Set(JSON.parse(raw))
    } catch {}

    // Auto-expand story tree ancestors
    if (storyTree) {
      const templateIds = storyTree.map((n) => n.id)
      const segs = currentPath.split("/").filter(Boolean)
      const onStoryPage = segs.length >= 2 && templateIds.includes(segs[1])
      const activePath = onStoryPage ? currentPath : localStorage.getItem(STORAGE_LAST_LOCATION)

      if (activePath) {
        const isActive = (nodeHref: string) => {
          const pathSegs = activePath.split("/").filter(Boolean)
          const relPath = "/" + pathSegs.slice(1).join("/")
          const target = nodeHref.replace(/\/$/, "")
          const here = relPath.replace(/\/$/, "")
          return here === target || here.startsWith(target + "/")
        }
        const ancestors = findAncestorIds(storyTree, isActive)
        if (ancestors.length > 0) {
          restoredExpanded.add("story")
          for (const id of ancestors) restoredExpanded.add(id)
        }
      }

      if (onStoryPage) {
        localStorage.setItem(STORAGE_LAST_LOCATION, currentPath)
      }
    }

    // Auto-expand Bible tree to current position
    const biblePos = loadBiblePosition()
    if (biblePos && bibleBooks) {
      setActiveBiblePos(biblePos)
      const book = bibleBooks.find((b) => b.code === biblePos.book)
      if (book) {
        restoredExpanded.add("bible")
        restoredExpanded.add(book.ot ? "bible-ot" : "bible-nt")
        restoredExpanded.add(`bible-${book.code}`)
      }
    }

    setExpanded(restoredExpanded)

    requestAnimationFrame(() => {
      const active =
        sidebarRef.current?.querySelector(".app-sidebar-tree-item.active") ??
        sidebarRef.current?.querySelector(".app-sidebar-bible-ch.active")
      if (active) active.scrollIntoView({ block: "center", behavior: "instant" })
    })
  }, [])

  // Persist expanded set
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_EXPANDED, JSON.stringify([...expanded]))
    } catch {}
  }, [expanded])

  // Listen for chapter changes from the Reader (prev/next, book picker)
  useEffect(() => {
    const onPosChange = (e: Event) => {
      const { book, chapter } = (e as CustomEvent).detail
      setActiveBiblePos({ book, chapter })
      if (bibleBooks) {
        const entry = bibleBooks.find((b) => b.code === book)
        if (entry) {
          setExpanded((prev) => {
            const next = new Set(prev)
            next.add("bible")
            // Close sibling testament, open the correct one
            const testId = entry.ot ? "bible-ot" : "bible-nt"
            const otherTestId = entry.ot ? "bible-nt" : "bible-ot"
            next.delete(otherTestId)
            next.add(testId)
            // Close sibling books, open this one
            const booksInTest = bibleBooks.filter((b) => b.ot === entry.ot)
            for (const b of booksInTest) next.delete(`bible-${b.code}`)
            next.add(`bible-${book}`)
            return next
          })
        }
      }
      // Scroll active chapter into view
      requestAnimationFrame(() => {
        const active = sidebarRef.current?.querySelector(".app-sidebar-bible-ch.active")
        if (active) active.scrollIntoView({ block: "center", behavior: "smooth" })
      })
    }
    window.addEventListener("bible-position-changed", onPosChange)
    return () => window.removeEventListener("bible-position-changed", onPosChange)
  }, [bibleBooks])

  useEffect(() => {
    const onToggle = () => setIsOpen((v) => !v)
    window.addEventListener("toggle-sidebar", onToggle)
    return () => window.removeEventListener("toggle-sidebar", onToggle)
  }, [])

  useEffect(() => {
    document.body.classList.toggle("app-sidebar-open", isOpen)
    window.dispatchEvent(new CustomEvent("sidebar-state-changed", { detail: { isOpen } }))
  }, [isOpen])

  async function share() {
    const ok = await shareCurrentPage()
    if (ok) {
      setShared(true)
      setTimeout(() => setShared(false), 1400)
    }
  }

  function toggleTopLevel(id: string) {
    setExpanded((prev) => exclusiveOpen(prev, id, TOP_LEVEL_IDS))
  }

  function hrefFor(route: string) {
    return route ? `/${iso}/${route}` : `/${iso}`
  }

  function isActivePath(href: string) {
    return isActiveFull(href)
  }

  function navigateToBibleChapter(book: string, chapter: number) {
    const pos = { book, chapter }
    try { localStorage.setItem(BIBLE_POS_KEY, JSON.stringify(pos)) } catch {}
    setActiveBiblePos(pos)
    showBible()
    const readerPath = `/${iso}`
    const onReaderPage = isReaderPath(window.location.pathname, iso)
    if (onReaderPage) {
      window.dispatchEvent(new CustomEvent("navigate-to-chapter", { detail: pos }))
    } else {
      window.location.href = `${readerPath}/`
    }
  }

  function bookDisplayName(book: BibleBookEntry): string {
    const localized = localizedBookNames.get(book.code)
    if (localized) return localized
    return lang === "es" ? book.nameEs : book.name
  }

  // --- Bible tree rendering ---

  function renderBibleChapters(book: BibleBookEntry) {
    const chapters = chaptersOf(book)
    return (
      <div className="app-sidebar-bible-chapters">
        {chapters.map((ch) => {
          const active = activeBiblePos?.book === book.code && activeBiblePos?.chapter === ch
          return (
            <button
              key={ch}
              type="button"
              className={`app-sidebar-bible-ch ${active ? "active" : ""}`}
              onClick={() => navigateToBibleChapter(book.code, ch)}
            >
              {ch}
            </button>
          )
        })}
      </div>
    )
  }

  /** The chapters the Bible has of a book: from its catalog, else 1 to the
   *  book's last. */
  function chaptersOf(book: BibleBookEntry): number[] {
    return availableChapters?.get(book.code) ?? Array.from({ length: book.chapters }, (_, i) => i + 1)
  }

  function renderBibleBook(book: BibleBookEntry, allBooksInTestament: BibleBookEntry[]) {
    const nodeId = `bible-${book.code}`
    const bookOpen = expanded.has(nodeId)
    const isActiveBook = activeBiblePos?.book === book.code
    const siblingIds = allBooksInTestament.map((b) => `bible-${b.code}`)

    return (
      <li key={book.code}>
        <button
          className={`app-sidebar-tree-row ${isActiveBook ? "active" : ""}`}
          type="button"
          onClick={() => {
            setExpanded((prev) => exclusiveOpen(prev, nodeId, siblingIds))
            if (!bookOpen) navigateToBibleChapter(book.code, chaptersOf(book)[0] ?? 1)
          }}
          style={{ paddingLeft: "1.7rem" }}
          aria-expanded={bookOpen}
        >
          <span className={`app-sidebar-arrow ${bookOpen ? "open" : ""}`}>›</span>
          <span className="app-sidebar-tree-label">{bookDisplayName(book)}</span>
          <span className="app-sidebar-tree-count">{chaptersOf(book).length}</span>
        </button>
        {bookOpen && renderBibleChapters(book)}
      </li>
    )
  }

  function renderBibleTestament(
    testamentId: string,
    label: string,
    booksList: BibleBookEntry[],
    siblingId: string,
  ) {
    const testOpen = expanded.has(testamentId)
    return (
      <li key={testamentId}>
        <button
          className="app-sidebar-tree-row"
          type="button"
          onClick={() => setExpanded((prev) => exclusiveOpen(prev, testamentId, [testamentId, siblingId]))}
          style={{ paddingLeft: "1rem" }}
          aria-expanded={testOpen}
        >
          <span className={`app-sidebar-arrow ${testOpen ? "open" : ""}`}>›</span>
          <span className="app-sidebar-tree-label">{label}</span>
          <span className="app-sidebar-tree-count">{booksList.length}</span>
        </button>
        {testOpen && (
          <ul className="app-sidebar-tree-children">
            {booksList.map((b) => renderBibleBook(b, booksList))}
          </ul>
        )}
      </li>
    )
  }

  // --- Story tree rendering ---

  function renderTreeNode(node: SidebarTreeNode, depth: number, siblingIds: string[]) {
    const hasChildren = node.children && node.children.length > 0
    const nodeOpen = expanded.has(node.id)
    const href = node.href ? fullHref(node.href) : undefined
    const active = href ? isActiveFull(href) : false
    const paddingLeft = `${1 + depth * 0.7}rem`

    if (!hasChildren && href) {
      return (
        <li key={node.id}>
          <a
            className={`app-sidebar-tree-item ${active ? "active" : ""}`}
            href={href}
            style={{ paddingLeft }}
          >
            {node.label[labelLang]}
          </a>
        </li>
      )
    }

    return (
      <li key={node.id}>
        <button
          className={`app-sidebar-tree-row ${active ? "active" : ""}`}
          type="button"
          onClick={() => {
            setExpanded((prev) => exclusiveOpen(prev, node.id, siblingIds))
            if (href && !nodeOpen) window.location.href = href
          }}
          style={{ paddingLeft }}
          aria-expanded={nodeOpen}
        >
          <span className={`app-sidebar-arrow ${nodeOpen ? "open" : ""}`}>›</span>
          <span className="app-sidebar-tree-label">{node.label[labelLang]}</span>
          {hasChildren && (
            <span className="app-sidebar-tree-count">{node.children!.length}</span>
          )}
        </button>
        {nodeOpen && hasChildren && (
          <ul className="app-sidebar-tree-children">
            {node.children!.map((child) =>
              renderTreeNode(child, depth + 1, node.children!.map((c) => c.id)),
            )}
          </ul>
        )}
      </li>
    )
  }

  const filteredBooks = bibleBooks?.filter((b) => !availableBooks || availableBooks.has(b.code)) ?? []
  const otBooks = filteredBooks.filter((b) => b.ot)
  const ntBooks = filteredBooks.filter((b) => !b.ot)

  const storyOpen = expanded.has("story")
  const bibleOpen = expanded.has("bible")

  return (
    <>
      {isOpen && (
        <button
          className="app-sidebar-backdrop"
          type="button"
          aria-label={t.close}
          onClick={() => setIsOpen(false)}
        />
      )}

      <aside ref={sidebarRef} className={`app-sidebar ${isOpen ? "open" : ""}`} aria-label={t.nav}>
        <div className="app-sidebar-header">
          <span className="app-sidebar-heading">{t.nav}</span>
          <button
            className="app-sidebar-close"
            type="button"
            aria-label={t.close}
            onClick={() => setIsOpen(false)}
          >
            ✕
          </button>
        </div>

        <ul className="app-sidebar-util">
          <li>
            <button type="button" onClick={share}>
              <span aria-hidden="true">⇪</span>
              {shared ? trReader("linkCopied") : trReader("shareLink")}
            </button>
          </li>
        </ul>

        <nav className="app-sidebar-nav">
          <ul className="app-sidebar-roots">
            {/* ── Stories ── */}
            {storyTree && storyTree.length > 0 && (
              <li className="app-sidebar-root">
                <button
                  className={`app-sidebar-root-row toggle ${activePane.pane === "story" ? "active" : ""}`}
                  type="button"
                  onClick={() => {
                    toggleTopLevel("story")
                    enterStories()
                  }}
                  aria-expanded={storyOpen}
                >
                  <span className={`app-sidebar-arrow ${storyOpen ? "open" : ""}`}>›</span>
                  <span className="app-sidebar-icon">📚</span>
                  <span className="app-sidebar-root-label">{tr("stories")}</span>
                </button>
                {storyOpen && (
                  <ul className="app-sidebar-tree-children">
                    {storyTree.map((tpl) =>
                      renderTreeNode(tpl, 0, storyTree.map((t) => t.id)),
                    )}
                  </ul>
                )}
              </li>
            )}

            {/* ── Bible (Standard+) ── */}
            {uiLevel >= 2 && bibleBooks && bibleBooks.length > 0 && (
              <li className="app-sidebar-root">
                <button
                  className={`app-sidebar-root-row toggle ${activePane.pane === "bible" ? "active" : ""}`}
                  type="button"
                  onClick={() => {
                    toggleTopLevel("bible")
                    if (!leaveStories()) showBible()
                  }}
                  aria-expanded={bibleOpen}
                >
                  <span className={`app-sidebar-arrow ${bibleOpen ? "open" : ""}`}>›</span>
                  <span className="app-sidebar-icon">📖</span>
                  <span className="app-sidebar-root-label">{tr("bible")}</span>
                </button>
                {bibleOpen && (
                  <ul className="app-sidebar-tree-children">
                    {otBooks.length > 0 && renderBibleTestament("bible-ot", t.ot, otBooks, "bible-nt")}
                    {ntBooks.length > 0 && renderBibleTestament("bible-nt", t.nt, ntBooks, "bible-ot")}
                  </ul>
                )}
              </li>
            )}

          </ul>
        </nav>
      </aside>
    </>
  )
}
