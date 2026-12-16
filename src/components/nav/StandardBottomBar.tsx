import { useEffect, useState } from "react"
import { useStore } from "@nanostores/react"
import { navigate } from "astro:transitions/client"
import {
  $activePane,
  clearStoriesReturn,
  enterStories,
  leaveStories,
  rememberTab,
  showBible,
  showSearch,
  storiesReturn,
} from "../../stores/branch-view-store"
import { currentUiLang } from "../../stores/region-store"
import { $selectedIso } from "../../stores/iso-store"
import { t } from "../../lib/bw/ui-locales"
import { loadVernacularNav, vernacularLabel, type VernacularStrings } from "../../lib/bw/vernacular-ui"
import { isReaderPath } from "../../lib/reader/bible-url"

const HINT_KEY = "bw-stories-hint-seen"

/**
 * The bottom tab bar (Standard mode, the default): Bible, Stories, Audio,
 * Search — icon + label columns, modelled on sab-pwa's BottomNavigationBar.
 * Stories is a tab of its own so visitors find the picture stories without
 * a mode switch; on a story page it is the active tab. A one-time hint
 * bubble points at it on the first visit.
 *
 * Stories is a full-screen mode: on its pages (the stories list on the
 * language's home, collections, stories) the bar gives way to one Bible
 * button in the top corner — "← John 3" when the visitor came from that
 * chapter. Opening Stories is a step in the browser's history, so Back leads
 * to the chapter too. `html[data-stories-mode]`
 * (set here) lets CSS free the space the bar took.
 *
 * Bible and Stories are both the language's home page (/<iso>/), each a
 * pane of it; from a story page they navigate there, with the chosen tab
 * remembered (branch-view-store.ts) so the page opens on it.
 *
 * Visibility is CSS-gated to `html[data-ui-level="2"]` (sidebar.css); this
 * component always renders, so it's mounted once in BaseLayout like
 * AppSidebar/BiblePickerSheet.
 */
export function StandardBottomBar() {
  const [pane, setPane] = useState(() => $activePane.get().pane)
  const [audio, setAudio] = useState({ hasAudio: false, inline: false })
  const [vern, setVern] = useState<VernacularStrings | null>(null)
  const [hint, setHint] = useState(false)
  const iso = useStore($selectedIso) || "eng"
  const onReaderPage = typeof window !== "undefined" && isReaderPath(window.location.pathname)

  useEffect(() => {
    setVern(null)
    loadVernacularNav(iso).then(setVern)
  }, [iso])

  useEffect(() => {
    const onPaneChanged = (e: Event) => {
      setPane((e as CustomEvent).detail?.pane)
    }
    const onAudioState = (e: Event) => {
      const detail = (e as CustomEvent).detail
      if (detail) setAudio({ hasAudio: !!detail.hasAudio, inline: !!detail.inline })
    }
    window.addEventListener("pane-changed", onPaneChanged)
    window.addEventListener("audio-bar-state-changed", onAudioState)
    return () => {
      window.removeEventListener("pane-changed", onPaneChanged)
      window.removeEventListener("audio-bar-state-changed", onAudioState)
    }
  }, [])

  // The hint, once: on the Bible, for a visitor who has never opened Stories.
  useEffect(() => {
    try {
      if (!localStorage.getItem(HINT_KEY) && onReaderPage && pane === "bible") {
        const id = setTimeout(() => setHint(true), 1500)
        return () => clearTimeout(id)
      }
    } catch {
      // no storage: no hint
    }
  }, [pane, onReaderPage])

  // Shown once: marked seen as it appears; it closes on any tap elsewhere
  // (it sits over the text, and a tap meant for a verse must reach it) and
  // by itself after a few seconds.
  useEffect(() => {
    if (!hint) return
    try {
      localStorage.setItem(HINT_KEY, "1")
    } catch {
      // no storage
    }
    const close = (e: PointerEvent) => {
      if (!(e.target as Element)?.closest?.(".stories-hint")) setHint(false)
    }
    document.addEventListener("pointerdown", close, true)
    const id = setTimeout(() => setHint(false), 8000)
    return () => {
      document.removeEventListener("pointerdown", close, true)
      clearTimeout(id)
    }
  }, [hint])

  function hintSeen() {
    setHint(false)
    try {
      localStorage.setItem(HINT_KEY, "1")
    } catch {
      // no storage
    }
  }

  const uiLang = currentUiLang()
  const tr = (k: string) => vernacularLabel(vern, `nav.${k}`, t(uiLang, `nav.${k}`))

  function openBible() {
    const back = storiesReturn()
    clearStoriesReturn()
    rememberTab("bible")
    if (onReaderPage && leaveStories()) return
    if (back && back.href !== window.location.pathname) navigate(back.href)
    else if (onReaderPage) showBible()
    else navigate(`/${iso}/`)
  }

  function openStories() {
    hintSeen()
    if (onReaderPage) {
      enterStories()
      window.scrollTo(0, 0)
    } else {
      rememberTab("story")
      navigate(`/${iso}/`)
    }
  }

  function toggleAudio() {
    if (!audio.hasAudio) return
    window.dispatchEvent(new CustomEvent("toggle-inline-audio"))
  }

  // On a story or category page, Stories is where the visitor is.
  const active = onReaderPage ? pane : "story"
  const pageType = typeof document !== "undefined" ? document.documentElement.dataset.pageType : undefined
  const storiesMode = onReaderPage ? pane === "story" : pageType === "story" || pageType === "category"

  useEffect(() => {
    const html = document.documentElement
    if (storiesMode) html.dataset.storiesMode = ""
    else delete html.dataset.storiesMode
  }, [storiesMode])

  if (storiesMode) {
    const back = storiesReturn()
    return (
      <button type="button" className="stories-bible-btn" onClick={openBible}>
        {back ? (
          <>
            <span aria-hidden="true">←</span> {back.label}
          </>
        ) : (
          <>
            <span aria-hidden="true">📖</span> {tr("bible")}
          </>
        )}
      </button>
    )
  }

  return (
    <nav className="standard-bottom-bar" aria-label={tr("navigation")}>
      <button
        type="button"
        className={`standard-bottom-tab ${active === "bible" ? "active" : ""}`}
        onClick={openBible}
      >
        <span className="standard-bottom-tab-icon" aria-hidden="true">📖</span>
        <span className="standard-bottom-tab-label">{tr("bible")}</span>
      </button>
      <div className="standard-bottom-tab-wrapper">
        <button
          type="button"
          className={`standard-bottom-tab ${active === "story" ? "active" : ""}`}
          onClick={openStories}
        >
          <span className="standard-bottom-tab-icon" aria-hidden="true">🖼️</span>
          <span className="standard-bottom-tab-label">{tr("stories")}</span>
        </button>
        {hint && (
          <button type="button" className="stories-hint" onClick={openStories}>
            {t(uiLang, "nav.storiesHint")}
            <span
              className="stories-hint-close"
              role="button"
              aria-label={t(uiLang, "nav.closeMenu")}
              onClick={(e) => {
                e.stopPropagation()
                hintSeen()
              }}
            >
              ×
            </span>
          </button>
        )}
      </div>
      <button
        type="button"
        className={`standard-bottom-tab ${audio.inline && active === "bible" ? "active" : ""}`}
        disabled={!audio.hasAudio || active !== "bible"}
        onClick={toggleAudio}
      >
        <span className="standard-bottom-tab-icon" aria-hidden="true">♪</span>
        <span className="standard-bottom-tab-label">{t(uiLang, "reader.tabAudio")}</span>
      </button>
      <button
        type="button"
        className={`standard-bottom-tab ${active === "search" ? "active" : ""}`}
        onClick={() => (onReaderPage ? showSearch() : navigate(`/${iso}/`))}
      >
        <span className="standard-bottom-tab-icon" aria-hidden="true">🔍</span>
        <span className="standard-bottom-tab-label">{tr("search")}</span>
      </button>
    </nav>
  )
}
