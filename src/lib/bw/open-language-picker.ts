/**
 * The site has one language selector (components/LanguagePicker.tsx, mounted
 * once by BaseLayout, outside the header: the header is hidden on some
 * pages, and a dialog inside a hidden element opens invisibly). Anything
 * that lets the visitor choose a language opens that one:
 *
 *   - from code: openLanguagePicker()
 *   - from markup: any element with `data-language-picker` (BaseLayout's
 *     head script listens for the click)
 *
 * The request is also left on `window`, for a tap that comes before the
 * selector has loaded: it opens as soon as it is there.
 */

/** What the choice is for: the language being read, or the left panel of
 *  the parallel view. */
export type PickerTarget = "reading" | "parallel-left"

export const OPEN_PICKER_EVENT = "open-language-picker"

declare global {
  interface Window {
    __bwPickerRequest?: PickerTarget | null
  }
}

export function openLanguagePicker(target: PickerTarget = "reading") {
  window.__bwPickerRequest = target
  window.dispatchEvent(new CustomEvent(OPEN_PICKER_EVENT))
}

/** The waiting request, if any; asking clears it. */
export function takePickerRequest(): PickerTarget | null {
  const target = window.__bwPickerRequest ?? null
  window.__bwPickerRequest = null
  return target
}
