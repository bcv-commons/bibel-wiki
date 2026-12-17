import { useEffect } from "react"
import { useStore } from "@nanostores/react"
import {
  $selectedLanguage,
  $secondaryLanguages,
  $languageNames,
  loadLanguageNames,
  initLanguageFromUrl,
} from "../stores/language-store"
import { t as translate, resolveUILang, localeCode } from "../lib/bw/ui-locales"
import { openLanguagePicker } from "../lib/bw/open-language-picker"
import "../styles/language-picker.css"

/** The header's language button; opens the site's one language selector. */
export default function LanguageButton() {
  const primary = useStore($selectedLanguage)
  const secondaries = useStore($secondaryLanguages)
  const names = useStore($languageNames)
  const lang = localeCode(resolveUILang(primary, secondaries))

  useEffect(() => {
    initLanguageFromUrl()
    loadLanguageNames()
  }, [])

  return (
    <button
      type="button"
      className="lang-button"
      onClick={() => openLanguagePicker()}
      aria-label={translate(lang, "app.changeLanguage")}
    >
      <span className="lang-button-globe">🌐</span>
      <span className="lang-button-label">{names[primary]?.n || primary.toUpperCase()}</span>
      {secondaries.length > 0 && <span className="lang-button-count">+{secondaries.length}</span>}
    </button>
  )
}
