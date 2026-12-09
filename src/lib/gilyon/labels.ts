/** Names of the Gilyon choices and kinds in the interface language. */

import { t } from '../bw/ui-locales';

/** "Off", a preset's name ("Reading") or "Custom". A preset added in
 *  config/gilyon.toml without a translation shows its own name. */
export function choiceLabel(lang: string, choice: string): string {
    if (choice === 'off') return t(lang, 'reader.gilyonOff');
    if (choice === 'custom') return t(lang, 'reader.gilyonCustom');
    const path = `reader.gilyonPreset_${choice}`;
    const s = t(lang, path);
    return s === path ? choice.charAt(0).toUpperCase() + choice.slice(1) : s;
}

/** The page for Custom. */
export const NOTES_SETTINGS_PATH = '/settings/notes';

/** sessionStorage: where the page's back button returns to. */
export const NOTES_RETURN_KEY = 'bw-notes-return';

/** Remember the page we're on before opening the notes page. */
export function rememberReturn(): void {
    try {
        sessionStorage.setItem(NOTES_RETURN_KEY, location.pathname + location.search + location.hash);
    } catch {
        /* private mode */
    }
}
