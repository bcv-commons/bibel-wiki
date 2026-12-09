import { describe, it, expect } from 'vitest';
import fixture from './__fixtures__/jos1.json';
import { parseRef, refLabel } from './refs';
import { bodyToHtml, bibleLinkRef } from './markdown';
import { kindOf, toItems, hasContent, type RawAnnotationFile, type RawBodyFile } from './model';
import { resolvePrefs } from './prefs';
import { GILYON_DEFAULTS } from './config';

describe('parseRef', () => {
    it('reads books, chapters, verses and ranges', () => {
        expect(parseRef('JOS')).toMatchObject({ book: 'JOS', chapter: null, verse: null });
        expect(parseRef('JOS 1')).toMatchObject({ chapter: 1, verse: null });
        expect(parseRef('JOS 1:5')).toMatchObject({ chapter: 1, verse: 5, endVerse: null });
        expect(parseRef('JOS 1:2-9')).toMatchObject({ chapter: 1, verse: 2, endChapter: 1, endVerse: 9 });
        expect(parseRef('JOS 1:18-2:3')).toMatchObject({ verse: 18, endChapter: 2, endVerse: 3 });
        expect(parseRef('1SA 3')).toMatchObject({ book: '1SA', chapter: 3 });
        expect(parseRef('not a ref')).toBeNull();
        expect(refLabel('DEU 34:5-8')).toBe('34:5-8');
    });
});

describe('bodyToHtml', () => {
    it('escapes everything and keeps a little Markdown', () => {
        expect(bodyToHtml('The word **Nun** is a *name*.', 'text/markdown')).toBe(
            '<p>The word <strong>Nun</strong> is a <em>name</em>.</p>'
        );
        expect(bodyToHtml('<script>alert(1)</script>', 'text/markdown')).toBe(
            '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>'
        );
        expect(bodyToHtml('<b>x</b> y', 'text/html')).toBe('<p>x y</p>');
    });

    it('turns Bible references and web addresses into links, nothing else', () => {
        expect(bibleLinkRef('bible:JOS.1:6')).toBe('JOS 1:6');
        expect(bodyToHtml('see [verse 6](bible:JOS.1:6)', 'text/markdown')).toContain('data-gil-ref="JOS 1:6"');
        expect(bodyToHtml('[site](https://example.org/a?b=1&c=2)', 'text/markdown')).toContain(
            'href="https://example.org/a?b=1&amp;c=2"'
        );
        expect(bodyToHtml('[bad](javascript:alert(1))', 'text/markdown')).not.toContain('href');
    });
});

describe('toItems', () => {
    const tsk = fixture.tsk as unknown as RawAnnotationFile;
    const bodies = fixture.tskBodies as unknown as RawBodyFile;

    it('places every annotation at its verse, keeping words and anchoring', () => {
        const items = toItems('eng_tsk', tsk, bodies, 'en');
        expect(items).toHaveLength(tsk.annotations.length);
        const outline = items.find((i) => i.ref === 'JOS 1:1-2')!;
        expect(outline).toMatchObject({ kind: 'intro', chapter: 1, verse: 1, verseSpan: '1-2' });
        expect(outline.html).toContain('Joshua');
        const xref = items.find((i) => i.kind === 'crossref')!;
        expect(xref.refs.length).toBeGreaterThan(0);
        expect(xref.anchoring.status).toBeTruthy();
    });

    it('sorts entities and speakers out, with their names', () => {
        const acai = fixture.acai as unknown as RawAnnotationFile;
        const items = toItems('acai', acai, null, 'en');
        const moses = items.find((i) => i.label === 'Moses')!;
        expect(moses).toMatchObject({ kind: 'entity', verse: 1, wordsLang: 'hbo' });
        expect(moses.words).toEqual(['מֹשֶׁ֖ה']);
        const speech = items.find((i) => i.kind === 'speech')!;
        expect(speech.label).toBe('LORD');
        expect(speech.words[1]).toBe('…');
        expect(items.every(hasContent)).toBe(true);
    });

    it('drops nothing that has content, and marks inline notes', () => {
        const svk = fixture.svk as unknown as RawAnnotationFile;
        const items = toItems('swe_svk', svk, null, 'sv');
        expect(items[0]).toMatchObject({ kind: 'note', selectorType: 'Point', inline: true });
        // No wording loaded, but its cross-reference keeps it.
        expect(hasContent(items[0])).toBe(true);
    });

    it('kindOf', () => {
        expect(kindOf({ id: 'x', motivation: 'commenting', category: ['gilyon:note/translation'], target: { selector: { type: 'Passage' } } })).toBe('note');
        expect(kindOf({ id: 'x', motivation: 'commenting', category: ['gilyon:note/introduction'], target: { selector: { type: 'Passage' } } })).toBe('intro');
    });
});

describe('resolvePrefs', () => {
    it('lays the visitor’s changes over the defaults', () => {
        const p = resolvePrefs({ kinds: { entity: true }, collections: { eng_tsk: false } }, GILYON_DEFAULTS);
        expect(p.enabled).toBe(GILYON_DEFAULTS.enabled);
        expect(p.kinds.entity).toBe(true);
        expect(p.kinds.note).toBe(GILYON_DEFAULTS.kinds.note);
        expect(p.collections.eng_tsk).toBe(false);
    });
});
