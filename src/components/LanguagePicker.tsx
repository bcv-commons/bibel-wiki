import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react"
import { useStore } from "@nanostores/react"
import { useLanguageSearch, addRecentLang, type LanguageSection } from "../lib/bw/useLanguageSearch"
import type { PickerLanguage } from "../lib/bw/language-list"
import { t as translate, resolveUILang, localeCode } from "../lib/bw/ui-locales"
import { OPEN_PICKER_EVENT, takePickerRequest, type PickerTarget } from "../lib/bw/open-language-picker"
import { pathWithinLanguage } from "../lib/bw/language-switch"
import { buildLangHref } from "../lib/bw/url-utils"
import { prefetchPkfText } from "../lib/reader/prefetch"
import { $selectedLanguage, $secondaryLanguages } from "../stores/language-store"
import { $parallelLeftLang, setParallelLeftLang } from "../stores/parallel-left-lang-store"
import { $lockedTemplate } from "../stores/template-lock-store"
import { $activeRegion, currentUiLang } from "../stores/region-store"
import "../styles/language-picker.css"

/** The parallel view's "Hebrew / Greek" choice. */
const ORIGINAL = "original"

// Section id → locale key (labels live in the locale files).
const SECTION_KEY: Record<LanguageSection["id"], string> = {
  recent: "picker.recent",
  region: "picker.thisRegion",
  suggested: "picker.suggested",
  pkf: "regionLanding.fullTextAudio",
  popular: "picker.popular",
  all: "picker.allLanguages",
}

/**
 * The site's one language selector. Mounted once by BaseLayout; everything
 * that offers a choice of language opens it (lib/bw/open-language-picker.ts).
 */
export default function LanguagePicker() {
  const [target, setTarget] = useState<PickerTarget | null>(null)

  useEffect(() => {
    const open = () => {
      const wanted = takePickerRequest()
      if (wanted) setTarget(wanted)
    }
    open() // asked for before this had loaded
    window.addEventListener(OPEN_PICKER_EVENT, open)
    return () => window.removeEventListener(OPEN_PICKER_EVENT, open)
  }, [])

  // The list loads and renders only while open.
  return target ? <PickerDialog target={target} onClose={() => setTarget(null)} /> : null
}

function LanguageRow({
  lang,
  index,
  selected,
  highlighted,
  onSelect,
  onPrefetch,
  uiLang,
}: {
  lang: PickerLanguage
  index?: number
  selected: boolean
  highlighted?: boolean
  onSelect: (iso: string) => void
  onPrefetch?: (iso: string) => void
  uiLang: string
}) {
  return (
    <button
      type="button"
      className={`lang-row${selected ? " selected" : ""}${highlighted ? " highlighted" : ""}`}
      data-index={index}
      onClick={() => onSelect(lang.iso)}
      onPointerDown={onPrefetch && (() => onPrefetch(lang.iso))}
      aria-pressed={selected}
    >
      <span className="lang-row-names">
        <span className="lang-row-vernacular">{lang.vernacular}</span>
        {lang.name !== lang.vernacular && (
          <span className="lang-row-english"> · {lang.name}</span>
        )}
      </span>
      {lang.pkf && (
        <span className="lang-badge lang-badge-pkf" title={translate(uiLang, "regionLanding.fullTextAudio")}>📖</span>
      )}
      {lang.timing ? (
        <span className="lang-badge lang-badge-timing" title={translate(uiLang, "picker.hasTiming")}>⏱</span>
      ) : lang.audio ? (
        <span className="lang-badge lang-badge-audio" title={translate(uiLang, "picker.hasAudio")}>🔊</span>
      ) : null}
      {lang.study && (
        <span className="lang-badge lang-badge-study" title={translate(uiLang, "regionLanding.studyAvailable")}>✦</span>
      )}
      <span className="lang-row-code">{lang.iso}</span>
    </button>
  )
}

function PickerDialog({ target, onClose }: { target: PickerTarget; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const primary = useStore($selectedLanguage)
  const secondaries = useStore($secondaryLanguages)
  const leftLang = useStore($parallelLeftLang)
  const region = useStore($activeRegion)
  const parallel = target === "parallel-left"

  const uiLang = localeCode(region ? currentUiLang() : resolveUILang(primary, secondaries))
  const tr = (k: string) => translate(uiLang, k)

  // The left panel never repeats the language being read.
  const exclude = useMemo(() => (parallel ? primary : null), [parallel, primary])
  const {
    query, setQuery, loading, results, sections,
    regionTierLabel, filterChips, activeFilter, setActiveFilter,
  } = useLanguageSearch(exclude)

  const [highlight, setHighlight] = useState(0)
  useEffect(() => setHighlight(0), [query, activeFilter])

  // The present page's language; none on the front page, a region's page…
  const within = pathWithinLanguage(window.location.pathname, $lockedTemplate.get())
  const current = parallel ? leftLang : within === null ? null : primary

  useEffect(() => {
    const d = dialogRef.current
    if (d && !d.open) d.showModal()
  }, [])

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${highlight}"]`)?.scrollIntoView({ block: "nearest" })
  }, [highlight])

  function handleSelect(iso: string) {
    if (iso !== ORIGINAL) addRecentLang(iso)
    onClose()
    if (parallel) setParallelLeftLang(iso)
    else if (iso !== current) window.location.href = buildLangHref(iso, within ?? "", secondaries)
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (!results?.length) return
    if (e.key === "ArrowDown") setHighlight((i) => Math.min(i + 1, results.length - 1))
    else if (e.key === "ArrowUp") setHighlight((i) => Math.max(i - 1, 0))
    else if (e.key === "Enter" && !e.nativeEvent.isComposing) handleSelect(results[highlight].iso)
    else return
    e.preventDefault()
  }

  // The "region" section uses the region's own tier label (from its TOML).
  const sectionLabel = (id: LanguageSection["id"]) =>
    id === "region" && regionTierLabel
      ? regionTierLabel[uiLang] ?? regionTierLabel.en
      : tr(SECTION_KEY[id])

  const onPrefetch = parallel ? undefined : prefetchPkfText

  return (
    <dialog
      ref={dialogRef}
      className="lang-dialog"
      aria-label={tr("picker.pick")}
      onClose={onClose}
      onClick={(e) => {
        // Backdrop click (target is the dialog element itself) closes.
        if (e.target === dialogRef.current) onClose()
      }}
    >
      <div className="lang-sheet">
        <div className="lang-sheet-header">
          <div className="lang-sheet-titlebar">
            <span className="lang-sheet-title">{tr("picker.pick")}</span>
            <button
              type="button"
              className="lang-sheet-close"
              aria-label={tr("biblePicker.close")}
              onClick={onClose}
            >
              ✕
            </button>
          </div>
          <input
            type="text"
            className="lang-search"
            placeholder={tr("picker.search")}
            aria-label={tr("picker.search")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            autoFocus
          />
          {filterChips.length > 0 && (
            <div className="lang-filters">
              {filterChips.map((chip) => (
                <button
                  key={chip.slug}
                  type="button"
                  className={`lang-filter-chip ${activeFilter === chip.slug ? "active" : ""}`}
                  onClick={() => setActiveFilter(activeFilter === chip.slug ? null : chip.slug)}
                >
                  {chip.name[uiLang] ?? chip.name.en}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="lang-list" ref={listRef}>
          {parallel && !results && (
            <button
              type="button"
              className={`lang-row${current === ORIGINAL ? " selected" : ""}`}
              onClick={() => handleSelect(ORIGINAL)}
              aria-pressed={current === ORIGINAL}
            >
              <span className="lang-row-names">
                <span className="lang-row-vernacular">{tr("reader.parallelOriginal")}</span>
              </span>
            </button>
          )}
          {loading ? (
            <div className="lang-empty">…</div>
          ) : results ? (
            results.length === 0 ? (
              <div className="lang-empty">{tr("picker.none")}</div>
            ) : (
              results.map((l, i) => (
                <LanguageRow
                  key={l.iso}
                  lang={l}
                  index={i}
                  selected={l.iso === current}
                  highlighted={i === highlight}
                  onSelect={handleSelect}
                  onPrefetch={onPrefetch}
                  uiLang={uiLang}
                />
              ))
            )
          ) : (
            sections?.map((section) => (
              <div key={section.id}>
                <div className="lang-section-label">{sectionLabel(section.id)}</div>
                {section.items.map((l) => (
                  <LanguageRow
                    key={l.iso}
                    lang={l}
                    selected={l.iso === current}
                    onSelect={handleSelect}
                    onPrefetch={onPrefetch}
                    uiLang={uiLang}
                  />
                ))}
              </div>
            ))
          )}
        </div>
      </div>
    </dialog>
  )
}
