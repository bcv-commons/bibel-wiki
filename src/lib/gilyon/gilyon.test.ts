import { describe, it, expect } from 'vitest';
import fixture from './__fixtures__/jos1.json';
import { parseRef, refLabel } from './refs';
import { bodyToHtml, bibleLinkRef } from './markdown';
import { kindOf, toItems, hasContent, type GilyonItem, type RawAnnotationFile, type RawBodyFile } from './model';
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
        expect(bodyToHtml('<b>x</b> y', 'text/html')).toBe('<b>x</b> y');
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
        expect(kindOf({ id: 'x', motivation: 'commenting', category: ['gilyon:note/study'], target: { selector: { type: 'Passage' } } })).toBe('note');
        expect(kindOf({ id: 'x', motivation: 'commenting', category: ['gilyon:note/introduction'], target: { selector: { type: 'Passage' } } })).toBe('intro');
    });
});

describe('presets', async () => {
    const { prefsFor } = await import('./prefs');
    const { GILYON_PRESETS, GILYON_CHOICES, GILYON_DEFAULT_CHOICE } = await import('./config');

    it('offers Off, the presets and Custom; translation notes only for translators', () => {
        expect(GILYON_CHOICES).toEqual(['off', 'reading', 'voices', 'study', 'translator', 'custom']);
        expect(GILYON_PRESETS.reading.kinds.speech).toBe(false);
        expect(GILYON_PRESETS.voices.kinds.speech).toBe(true);
        expect(GILYON_DEFAULT_CHOICE).toBe('reading');
        expect(GILYON_PRESETS.reading.kinds.translation).toBe(false);
        expect(GILYON_PRESETS.study.kinds.translation).toBe(false);
        expect(GILYON_PRESETS.translator.kinds.translation).toBe(true);
        expect(prefsFor('off').enabled).toBe(false);
        expect(prefsFor('custom', { kinds: { translation: true } }).kinds.translation).toBe(true);
    });

    it('sorts translation notes into their own kind', () => {
        expect(kindOf({ id: 'x', category: ['gilyon:note/translation'], target: { selector: { type: 'Words' } } })).toBe('translation');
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

describe('placeItem (alignment → words)', async () => {
    const { placeItem } = await import('./anchor');
    const { parseLinks } = await import('../reader/partAlignments');
    // Joshua 1:1 in Folkbibeln: "När Herrens tjänare Mose var död sade Herren …"
    const links = {
        key: 'JOS 1:1',
        position: 0,
        source: {
            units: [
                ['0600100100111', 'particle', 'וַ', 0],
                ['0600100100121', 'prefix', 'יְ', 1],
                ['0600100100122', 'stem', 'הִי', 1],
                ['0600100100311', 'stem', 'מוֹת', 2],
                ['0600100100411', 'stem', 'מֹשֶׁה', 3],
                ['0600100100511', 'stem', 'עֶבֶד', 4],
                ['0600100100611', 'stem', 'יְהוָה', 5]
            ] as [string, string, string, number][],
            tokens: [
                ['060010010011', '2050b', 0, 0],
                ['060010010012', '1961', 1, 2],
                ['060010010031', '4194', 1, 3],
                ['060010010041', '4872', 1, 4],
                ['060010010051', '5650', 1, 5],
                ['060010010061', '3068', 1, 6]
            ] as [string, string, number, number][]
        },
        links: parseLinks('0:0 2:4 3:5 4:3 5:2 6:1')
    };
    const byKey = new Map([['JOS 1:1', { verse: 1, links }]]);
    const item = (sourceIds: object, tier?: string) =>
        ({ chapter: 1, verse: 1, sourceIds, anchoring: { status: 'derived', tier } }) as unknown as GilyonItem;

    it('puts Words on the words they are linked to', () => {
        expect(placeItem(item({ words: ['o060010010041'] }), byKey, 'JOS')).toEqual({ verse: 1, positions: [3], point: false });
        expect(placeItem(item({ words: ['o060010010051', 'o060010010061'] }), byKey, 'JOS')?.positions).toEqual([1, 2]);
    });

    it('a Range takes every word from first to last', () => {
        expect(placeItem(item({ first: 'o060010010031', last: 'o060010010051' }), byKey, 'JOS')?.positions).toEqual([2, 3, 5]);
    });

    it('a Point goes after its `after` word, never for a low tier', () => {
        expect(placeItem(item({ after: 'o060010010012' }, 'high'), byKey, 'JOS')).toEqual({ verse: 1, positions: [4], point: true });
        // "Moses, servant" is "tjänare Mose" here: after both, not between.
        expect(placeItem(item({ after: 'o060010010051' }, 'high'), byKey, 'JOS')?.positions).toEqual([3]);
        expect(placeItem(item({ after: 'o060010010051' }, 'low'), byKey, 'JOS')?.positions).toEqual([]);
        // Between two words the translation has in the same order: placed.
        expect(placeItem(item({ after: 'o060010010051', before: 'o060010010031' }, 'high'), byKey, 'JOS')?.positions).toEqual([3]);
        // In the other order there: no such place, it stays at the verse.
        expect(placeItem(item({ after: 'o060010010051', before: 'o060010010061' }, 'high'), byKey, 'JOS')).toEqual({ verse: 1, positions: [], point: false });
    });

    it('a verse the alignment has no key for stays where it is', () => {
        expect(placeItem({ ...item({ words: ['o060010020011'] }), verse: 2 }, byKey, 'JOS')).toBeNull();
    });
});

describe('translation notes', () => {
    it('a collection of translation notes has translation introductions too', async () => {
        const { forTranslators } = await import('./model');
        const file = {
            gilyon: '0.1',
            id: 'tn',
            annotations: [
                { id: 'a', category: ['gilyon:note/introduction'], target: { selector: { type: 'Passage', ref: 'JOS 1' } } },
                { id: 'b', category: ['gilyon:note/translation'], target: { selector: { type: 'Passage', ref: 'JOS 1:1' } } }
            ]
        } as RawAnnotationFile;
        expect(toItems('eng_tn', file, null, 'en').map((i) => i.kind)).toEqual(['intro', 'translation']);
        expect(forTranslators(toItems('eng_tn', file, null, 'en')).map((i) => i.kind)).toEqual(['translation', 'translation']);
        // A book introduction alone stays one, until the chapter's notes join it.
        expect(forTranslators(toItems('eng_tn', { ...file, annotations: [file.annotations[0]] }, null, 'en'))[0].kind).toBe('intro');
    });
});

describe('speeches', () => {
    const quotation = (id: string, ref: string, first: string, last: string, links: object[], source: object) =>
        ({
            id: `x/a/${id}`,
            motivation: 'classifying',
            category: ['gilyon:discourse/quotation'],
            target: { text: 'heb', selector: { type: 'Range', ref, first, last } },
            links,
            source: { quotation: id, ...source }
        }) as never;

    it('joins a speech with its hearers, and names it from its words', async () => {
        const { joinSpeeches, wordNames } = await import('./model');
        const sp = toItems('speakers', { gilyon: '0.1', id: 's', annotations: [
            quotation('q1', 'JOS 1:2-9', 'o060010020011', 'o060010090151', [
                { rel: 'speaker', target: { selector: { type: 'Words', words: ['o060010010081'] } }, label: { hbo: 'יהוה' } },
                { rel: 'speaker', entity: 'bcv-speaker:c0001', label: { hbo: 'יהוה' } }
            ], { level: 1, divine: true }),
            quotation('q2', 'JOS 1:11', 'o060010110011', 'o060010110293', [
                { rel: 'speaker', target: { selector: { type: 'Words', words: ['o060010100021'] } }, label: { hbo: 'יְהֹושֻׁעַ' } }
            ], { level: 1 })
        ] } as RawAnnotationFile, null, 'en');
        const ad = toItems('addressees', { gilyon: '0.1', id: 'a', annotations: [
            { id: 'y/a/q1', motivation: 'identifying', category: ['gilyon:discourse/addressee'],
              target: { selector: { type: 'Range', ref: 'JOS 1:2-9' } },
              links: [
                { rel: 'addressee', entity: 'acai:person:Joshua.2', label: { en: 'Joshua (Son of Nun)' } },
                { rel: 'speaker', entity: 'acai:deity:Lord', label: { en: 'LORD' } }
              ], source: { quotation: 'q1' } }
        ] } as RawAnnotationFile, null, 'en');
        const names = wordNames(toItems('em', { gilyon: '0.1', id: 'e', annotations: [
            { id: 'e1', motivation: 'identifying', category: ['gilyon:entity/person'],
              target: { selector: { type: 'Words', ref: 'JOS 1:10', words: ['o060010100021'] } },
              links: [{ rel: 'denotes', entity: 'bcv-entity:x', label: { hbo: 'יְהֹושֻׁעַ' } }, { rel: 'denotes', entity: 'acai:person:Joshua.2', label: { en: 'Joshua (Son of Nun)' } }] }
        ] } as RawAnnotationFile, null, 'en'));
        const out = joinSpeeches([...sp, ...ad], names);
        expect(out.map((i) => [i.speech!.quotation, i.speech!.speakerName, i.speech!.speakerAcai, i.speech!.hearerNames])).toEqual([
            ['q1', 'LORD', 'acai:deity:Lord', ['Joshua (Son of Nun)']],
            ['q2', 'Joshua (Son of Nun)', 'acai:person:Joshua.2', []]
        ]);
        expect(out[0].speech!.divine).toBe(true);
    });

    it('finds a speech’s words per verse through the alignment', async () => {
        const { speechSpans } = await import('./anchor');
        const { parseLinks } = await import('../reader/partAlignments');
        const verse = (v: number, n: number) => ({
            key: `JOS 1:${v}`,
            position: v,
            source: {
                units: Array.from({ length: n }, (_, i) => [`0600100${v}0${i + 1}11`, 'stem', '', i]),
                tokens: Array.from({ length: n }, (_, i) => [`0600100${v}0${i + 1}1`.padEnd(12, '1'), '', 1, i])
            },
            links: parseLinks(Array.from({ length: n }, (_, i) => `${i}:${i}`).join(' '))
        });
        const byKey = new Map([1, 2, 3].map((v) => [`JOS 1:${v}`, { verse: v, links: verse(v, 4) as unknown as import('../reader/partAlignments').PartsVerseLinks }]));
        const ids = (v: number) => byKey.get(`JOS 1:${v}`)!.links.source.tokens.map((t) => t[0]);
        const item = { sourceIds: { first: 'o' + ids(1)[2], last: 'o' + ids(3)[1] } } as GilyonItem;
        expect(speechSpans(item, byKey, 'JOS', 1)).toEqual([
            { verse: 1, from: 2, to: null },
            { verse: 2, from: null, to: null },
            { verse: 3, from: null, to: 1 }
        ]);
    });
});

describe('names in the Bible’s own words', () => {
    it('cuts the linked words from the verse as they stand', async () => {
        const { renderedWords } = await import('./anchor');
        const { parseLinks } = await import('../reader/partAlignments');
        // "Maka orang-orang Israel berkata kepada orang Hewi itu" — Israel (w2) → 1-3, Hivite (w4) → 6-7.
        const links = {
            key: 'JOS 9:7',
            position: 0,
            source: {
                units: [['0600900700211', 'stem', '', 0], ['0600900700411', 'stem', '', 1]] as [string, string, string, number][],
                tokens: [['060090070021', '', 1, 0], ['060090070041', '', 1, 1]] as [string, string, number, number][]
            },
            links: parseLinks('0:1-3 1:6-7')
        };
        const byKey = new Map([['JOS 9:7', { verse: 7, links }]]);
        const texts = new Map([[7, 'Maka orang-orang Israel berkata kepada orang Hewi itu']]);
        expect(renderedWords(['o060090070021'], byKey, 'JOS', 9, texts)).toBe('orang-orang Israel');
        expect(renderedWords(['o060090070041'], byKey, 'JOS', 9, texts)).toBe('orang Hewi');
        expect(renderedWords(['o060090080011'], byKey, 'JOS', 9, texts)).toBeNull();
    });
});

describe('HTML bodies', () => {
    it('keeps the allowed elements and Bible links, and nothing else', async () => {
        const { bodyToHtml } = await import('./markdown');
        const html = bodyToHtml(
            '<p class="x" onclick="evil()"><strong>Rahab</strong> hid them (<a href="bible:JOS.2:4-6">2:4-6</a>; <a href="javascript:alert(1)">x</a>).</p><script>alert(1)</script><img src=x onerror=alert(1)> a &amp; b < c',
            'text/html'
        );
        expect(html).toBe(
            '<p><strong>Rahab</strong> hid them (<a class="gil-ref" href="#" data-gil-ref="JOS 2:4-6">2:4-6</a>; x).</p>alert(1) a &amp; b &lt; c'
        );
    });
});
