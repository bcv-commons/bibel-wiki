import { describe, expect, it } from 'vitest';
import { chapterVerses } from '../sofria';
import { helloaoToSofria } from '../sofria/convert';
import { chapterFingerprint, withoutTitles } from './partAlignments';

// Psalm 117-like: a title counted into verse 1, as the BSB has it (PSA 3).
const json = {
    chapter: {
        number: 3,
        content: [
            { type: 'verse', number: 1, content: [{ text: 'A Psalm of David.', descriptive: true }, { lineBreak: true }, { text: 'O LORD, how my foes', poem: 1 }, { text: 'have increased!', poem: 2 }] },
            { type: 'verse', number: 2, content: [{ text: 'Many say of me,', poem: 1 }] }
        ]
    }
};

describe('a title inside verse 1', () => {
    const verses = chapterVerses(helloaoToSofria(json, 'PSA', { lang: 'eng', abbr: 'BSB' }));
    it('is known beside the verse text, which keeps it', () => {
        expect(verses[0]).toMatchObject({ num: 1, title: 'A Psalm of David.' });
        expect(verses[0].text).toMatch(/^A Psalm of David\. O LORD/);
        expect(verses[1].title).toBeUndefined();
    });
    it('can be left out, to find the edition published without it', async () => {
        const plain = withoutTitles(verses)!;
        expect(plain[0].text).toBe('O LORD, how my foes have increased!');
        expect(await chapterFingerprint(3, plain)).not.toBe(await chapterFingerprint(3, verses));
        expect(withoutTitles([verses[1]])).toBeNull();
    });
});
