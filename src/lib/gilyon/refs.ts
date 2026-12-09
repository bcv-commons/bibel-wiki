/**
 * Gilyon references: "JOS", "JOS 1", "JOS 1:5", "JOS 1:2-9", "JOS 1:18-2:3".
 * USFM book codes, chapter and verse numbers.
 */

export interface GilyonRef {
    book: string;
    chapter: number | null;
    verse: number | null;
    /** Last chapter and verse of a range, when the reference is one. */
    endChapter: number | null;
    endVerse: number | null;
}

const REF = /^([0-9A-Z]{3})(?:\s+(\d+)(?::(\d+))?(?:-(?:(\d+):)?(\d+))?)?$/i;

export function parseRef(ref: string): GilyonRef | null {
    const m = REF.exec(ref.trim());
    if (!m) return null;
    const chapter = m[2] ? Number(m[2]) : null;
    const verse = m[3] ? Number(m[3]) : null;
    let endChapter: number | null = null;
    let endVerse: number | null = null;
    if (m[5]) {
        if (verse == null) {
            // "JOS 1-3": chapters.
            endChapter = Number(m[5]);
        } else {
            endChapter = m[4] ? Number(m[4]) : chapter;
            endVerse = Number(m[5]);
        }
    }
    return { book: m[1].toUpperCase(), chapter, verse, endChapter, endVerse };
}

/** "JOS 1:2-9" → "1:2-9" (the book left out), for a label. */
export function refLabel(ref: string): string {
    return ref.replace(/^[0-9A-Z]{3}\s*/i, '');
}
