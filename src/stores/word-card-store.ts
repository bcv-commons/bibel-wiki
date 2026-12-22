import { atom } from "nanostores"

/**
 * The word card: tapping a word of the Bible text shows the Hebrew or Greek
 * word behind it (src/lib/gilyon/wordcard.ts). Off until the visitor turns
 * it on with its button in the reader's top bar; kept in their browser.
 * (The parallel view shows the same in its own word popover, always.)
 */

const STORAGE_KEY = "bw-word-card"

function load(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(STORAGE_KEY) === "1"
  } catch {
    return false
  }
}

export const $wordCard = atom<boolean>(load())

/** Whether the chapter on screen has the word alignment the card needs;
 *  null while that isn't known. Set by the reader. */
export const $wordCardHere = atom<boolean | null>(null)

export function setWordCard(on: boolean) {
  $wordCard.set(on)
  try {
    localStorage.setItem(STORAGE_KEY, on ? "1" : "0")
  } catch {
    /* private mode */
  }
}
