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

    it('a Composite takes the words of all its parts', () => {
        const parts = [{ first: 'o060010010051', last: 'o060010010061' }, { words: ['o060010010031'] }];
        expect(placeItem(item({ parts }), byKey, 'JOS')?.positions).toEqual([1, 2, 5]);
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
        expect(speechSpans(item, byKey)).toEqual([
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
        expect(renderedWords(['o060090070021'], byKey, 'JOS', texts)).toBe('orang-orang Israel');
        expect(renderedWords(['o060090070041'], byKey, 'JOS', texts)).toBe('orang Hewi');
        expect(renderedWords(['o060090080011'], byKey, 'JOS', texts)).toBeNull();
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

describe('the bcv-commons speaker layer (adapter)', () => {
    const head =
        'id\tlevel\tparent\tspeaker\tspeaker_ref\tspeaker_basis\tspeaker_id\tspeaker_name\tspeaker_name_ref\tspeaker_members\tdivine\tquote_type\tbasis\tfirst\tlast\tpieces';
    /** The dataset's rows as it publishes them: one JSON object a line. */
    const rows = (table: string) => {
        const lines = table.split('\n').filter((l) => l && !l.startsWith('#'));
        const cols = lines[0].split('\t');
        return lines
            .slice(1)
            .map((l) => JSON.stringify(Object.fromEntries(cols.map((c, i) => [c, l.split('\t')[i] ?? '']))))
            .join('\n');
    };
    const tsv = [
        '# a comment',
        head,
        'q00030\t1\t\tנָחָשׁ\t010030010013\tinquit\tc0003\t\t\t\t\tNormal\tblock\t010030010101\t010030010201\t1',
        'q00031\t1\t\tאֱלֹהִים\t010030090021\tinquit\tc0001\tיהוה\t010020160021\t\tY\tNormal\tblock\t010030090051\t010030090061\t1',
        'q00032\t1\t\t\t\t\tc0003\t\t\t\t\tNormal\tblock\t010030040031\t010030050101\t1',
        'q09999\t1\t\tרוּת\t080010160021\tinquit\tc0900\t\t\t\t\tNormal\tblock\t080010160031\t080010170101\t1'
    ].join('\n');

    it('gives a book’s speeches, named by the Hebrew words and a speaker id', async () => {
        const { convert } = await import('./vendor/bcv.mjs');
        const c = await convert({ dataset: 'speakers', book: 'GEN', files: { quotations: rows(tsv) } });
        const manifest = c.manifest as { files: Array<{ path: string; ref: string }> };
        expect(manifest.files.map((f) => f.ref)).toEqual(['GEN 3']);
        const items = toItems('bcv_speakers', c.files.get(manifest.files[0].path) as RawAnnotationFile, null, 'en');
        expect(items.map((i) => i.kind)).toEqual(['speech', 'speech', 'speech']);
        const god = items.find((i) => i.speech!.quotation === 'q00031')!.speech!;
        expect(god.divine).toBe(true);
        expect(god.speakerId).toBe('bcv-speaker:c0001');
        // No English: the person's own Hebrew name before the words naming them here.
        expect(god.speakerName).toBeNull();
        expect(god.speakerHbo).toBe('יהוה');
        expect(god.speakerWords).toEqual(['o010030090021']);
    });

    it('a speech not named here takes the speaker’s name from the chapter’s others', async () => {
        const { convert } = await import('./vendor/bcv.mjs');
        const { nameBySpeaker } = await import('./anchor');
        const c = await convert({ dataset: 'speakers', book: 'GEN', files: { quotations: rows(tsv) } });
        const items = toItems('bcv_speakers', c.files.get('gen003.gilyon.json') as RawAnnotationFile, null, 'en').map((i) =>
            i.speech!.quotation === 'q00030' ? { ...i, speech: { ...i.speech!, speakerLocal: 'the serpent' } } : i
        );
        const named = nameBySpeaker(items);
        expect(named.find((i) => i.speech!.quotation === 'q00032')!.speech!.speakerLocal).toBe('the serpent');
        expect(named.find((i) => i.speech!.quotation === 'q00031')!.speech!.speakerLocal).toBeUndefined();
        // Named differently at two speeches: the most frequent name in all.
        const twice = nameBySpeaker([
            ...items,
            ...items.filter((i) => i.speech!.quotation !== 'q00031').map((i) => ({ ...i, id: i.id + 'b', speech: { ...i.speech!, speakerLocal: 'it' } })),
            ...items.filter((i) => i.speech!.quotation === 'q00030').map((i) => ({ ...i, id: i.id + 'c' }))
        ]);
        expect(new Set(twice.filter((i) => i.speech!.speakerId === 'bcv-speaker:c0003').map((i) => i.speech!.speakerLocal))).toEqual(new Set(['the serpent']));
    });

    it('words naming two speakers name the one they name most; a speech without an id joins its twin', async () => {
        const { convert } = await import('./vendor/bcv.mjs');
        const { joinSpeeches } = await import('./model');
        const row = (id: string, speaker: string, first: string) =>
            `${id}\t1\t\tקוֹל\t230060080031\tinquit\t${speaker}\t\t\t\t\tNormal\tblock\t${first}\t${first}\t1`;
        const text = [head, row('q1', 'c0452', '230060080051'), row('q2', 'c0001', '230060090031'), row('q3', 'c0001', '230060110051'), row('q4', '', '230060120011')].join('\n');
        const c = await convert({ dataset: 'speakers', book: 'ISA', files: { quotations: rows(text) } });
        const items = joinSpeeches(toItems('bcv_speakers', c.files.get('isa006.gilyon.json') as RawAnnotationFile, null, 'en'), new Map());
        const of = (list: GilyonItem[], q: string) => list.find((i) => i.speech!.quotation === q)!.speech!;
        expect(of(items, 'q4').speakerId).toBe('bcv-speaker:c0001');
        expect(of(items, 'q2').speakerWords).toEqual(['o230060080031']);
        expect(of(items, 'q1').speakerWords).toEqual([]);
    });

    it('is configured for every book, for speeches only', async () => {
        const { GILYON_ADAPTED } = await import('./config');
        const a = GILYON_ADAPTED.find((x) => x.adapter === 'bcv')!;
        expect(a.resource).toBe('speakers');
        expect(a.kinds).toEqual(['speech']);
        expect(a.yieldsTo).toBeUndefined();
        expect(a.books).toHaveLength(66);
        expect(a.books).toContain('MAT');
    });
});

describe('names from the language’s Bibles', () => {
    it('words the naming words as its Bibles usually do', async () => {
        const { glossOf } = await import('./anchor');
        const lexemeOf = new Map([
            ['230020010041', { lexeme: '3470', content: true }],
            ['060020030021', { lexeme: '4428', content: true }],
            ['060020030031', { lexeme: '3405', content: true }],
            ['060020030011', { lexeme: '2050b', content: false }],
            ['010010010011', { lexeme: '9999', content: true }]
        ]);
        const glosses = new Map([['hbo:3470', 'jesaja'], ['hbo:4428', 'könig'], ['hbo:3405', 'jericho'], ['hbo:2050b', 'und']]);
        expect(glossOf(['o230020010041'], lexemeOf, glosses, 'hbo:')).toBe('Jesaja');
        // The words that carry meaning, each once, in order.
        expect(glossOf(['o060020030011', 'o060020030021', 'o060020030031'], lexemeOf, glosses, 'hbo:')).toBe('König Jericho');
        // A word with no rendering: no name. Unknown words: none either.
        expect(glossOf(['o010010010011'], lexemeOf, glosses, 'hbo:')).toBeNull();
        expect(glossOf(['o999'], lexemeOf, glosses, 'hbo:')).toBeNull();
    });
});

describe('notes counted in English verses', () => {
    const map = { 'PSA 3:1': 'PSA 3:title', 'PSA 3:2': 'PSA 3:1', 'PSA 3:3': 'PSA 3:2', 'JOL 3:1': 'JOL 2:28', 'JOL 4:1': 'JOL 3:1' };
    const item = (chapter: number, verse: number, verseSpan: string | null = null) => ({ chapter, verse, verseSpan }) as unknown as GilyonItem;

    it('stay at their verse in an English Bible, and move with a Bible that numbers as the Hebrew', async () => {
        const { fromEnglish, placeEnglish } = await import('./anchor');
        const source = fromEnglish(map);
        const here = () => false;
        const english = new Map([['PSA 3:2', { verse: 1 }], ['PSA 3:3', { verse: 2 }]]);
        const hebrew = new Map([['PSA 3:1', { verse: 1 }], ['PSA 3:2', { verse: 2 }], ['PSA 3:3', { verse: 3 }]]);
        expect(placeEnglish(item(3, 1), english, 'PSA', source, 3, here)?.verse).toBe(1);
        expect(placeEnglish(item(3, 1, '1-2'), hebrew, 'PSA', source, 3, here)).toMatchObject({ verse: 2, verseSpan: '2-3' });
        // English Joel 3:1 is in chapter 4 there: not shown at its 3:1.
        expect(placeEnglish(item(3, 1), new Map([['JOL 3:1', { verse: 1 }]]), 'JOL', source, 3, here)).toBeNull();
        // A verse the alignment doesn't have: as it was.
        expect(placeEnglish(item(1, 5), new Map(), 'GEN', source, 1, here)?.verse).toBe(5);
    });

    it('cross-references are read for every book and language, Tyndale only when chosen', async () => {
        const { GILYON_ADAPTED, GILYON_DEFAULTS } = await import('./config');
        const x = GILYON_ADAPTED.find((a) => a.key === 'openbible_xref')!;
        expect(x).toMatchObject({ adapter: 'helloao', resource: 'cross-references', top: 5, books: null, languages: {} });
        expect(GILYON_DEFAULTS.collections.tyndale_study).toBe(false);
    });
});

describe('unfoldingWord’s Translation Notes', () => {
    it('are read for every book, for translators', async () => {
        const { GILYON_ADAPTED } = await import('./config');
        expect(GILYON_ADAPTED.find((a) => a.key === 'uw_tn')).toMatchObject({
            adapter: 'unfoldingword', resource: 'en_tn', kinds: ['translation'], books: null, languages: { en: 'eng' }
        });
    });

    it('a note on words apart keeps them all, at the verse of its fallback', () => {
        const items = [
            { type: 'Words', ref: 'JHN 3:1', words: ['n1'], check: { n1: 'Ἦν' } },
            { type: 'Range', ref: 'JHN 3:1', first: 'n3', last: 'n9', check: { n3: 'ἄνθρωπος', n9: 'αὐτῷ' } }
        ];
        const file = {
            gilyon: '0.1', id: 'x',
            annotations: [{ id: 'a', category: ['gilyon:note/translation'],
                target: { text: 'grc', selector: { type: 'Composite', items }, fallback: { type: 'Passage', ref: 'JHN 3:1' } } }]
        } as unknown as RawAnnotationFile;
        expect(toItems('uw_tn', file, null, 'en')[0]).toMatchObject({
            kind: 'translation', chapter: 3, verse: 1, words: ['Ἦν', '…', 'ἄνθρωπος', '…', 'αὐτῷ'],
            sourceIds: { parts: [{ words: ['n1'] }, { first: 'n3', last: 'n9' }] }
        });
    });
});

describe('Bibles that divide the chapters their own way', () => {
    // Joel: Hebrew 3:1-5 is English 2:28-32, Hebrew 4 is English 3.
    const eng: Record<string, string> = { 'JOL 3:1': 'JOL 2:28', 'JOL 3:2': 'JOL 2:29', 'JOL 4:1': 'JOL 3:1', 'JOL 4:2': 'JOL 3:2' };

    it('a page draws on the chapters its verses have in each numbering', async () => {
        const { numbersFrom } = await import('../reader/partAlignments');
        expect(numbersFrom('JOL', 3, eng, eng)).toEqual({ source: [3, 4], english: [3] });
        expect(numbersFrom('JOL', 2, eng, eng)).toEqual({ source: [2, 3], english: [2] });
        expect(numbersFrom('JOL', 4, {}, eng)).toEqual({ source: [4], english: [3, 4] });
        expect(numbersFrom('GEN', 1, eng, eng)).toEqual({ source: [1], english: [1] });
    });

    it('keeps the notes of its own verses only, under its own chapter', async () => {
        const { placeItems, fromEnglish } = await import('./anchor');
        const links = (key: string) => ({ key, position: 0, source: { units: [], tokens: [] }, links: new Map() });
        const note = (over: object) =>
            ({ id: 'x', kind: 'note', chapter: 3, verse: 1, verseSpan: null, sourceIds: {}, anchoring: { status: 'authored' }, ...over }) as unknown as GilyonItem;
        const page = (chapter: number, map: Record<string, string>, keys: Array<[number, string]>, items: GilyonItem[]) =>
            placeItems(
                { book: 'JOL', chapter, lang: 'en', available: [], shown: new Map(), items },
                { edition: { edition: 'e', file: '', verseMap: '', index: '_index' }, map, verses: new Map(keys.map(([v, k]) => [v, [links(k)]])) },
                undefined,
                fromEnglish(eng)
            ).items.map((i) => [i.id, i.chapter, i.verse]);
        // Hebrew numbering, Joel 4: the English notes on chapter 3.
        expect(
            page(4, {}, [[1, 'JOL 4:1'], [2, 'JOL 4:2']], [
                note({ id: 'intro3', english: true, verse: null }),
                note({ id: 'e3:2', english: true, verse: 2 }),
                note({ id: 'h4:1', chapter: 4 })
            ])
        ).toEqual([['intro3', 3, null], ['e3:2', 4, 2], ['h4:1', 4, 1]]);
        // Hebrew Joel 3 has English 2:28, not its 3:1 nor the rest of 2.
        expect(
            page(3, {}, [[1, 'JOL 3:1'], [2, 'JOL 3:2']], [
                note({ id: 'intro3', english: true, verse: null }),
                note({ id: 'e3:1', english: true }),
                note({ id: 'e2:28', english: true, chapter: 2, verse: 28 }),
                note({ id: 'e2:5', english: true, chapter: 2, verse: 5 })
            ])
        ).toEqual([['e2:28', 3, 1]]);
        // English numbering, Joel 3: words of Hebrew 4, none of Hebrew 3.
        expect(page(3, eng, [[1, 'JOL 4:1']], [note({ id: 'h3:1' }), note({ id: 'h4:1', chapter: 4 })])).toEqual([['h4:1', 3, 1]]);
    });

    it('keeps a note that runs on into the chapter from an earlier one', async () => {
        const { runsInto } = await import('./anchor');
        const note = (ref: string) => ({ ref }) as GilyonItem;
        expect(runsInto(note('PSA 20:1-24:10'), 22)).toBe(true);
        expect(runsInto(note('PSA 20:1-9'), 22)).toBe(false);
        expect(runsInto(note('PSA 22:1-23:6'), 22)).toBe(false);
    });

    it('a speech has its verses in the Bible’s own numbers', async () => {
        const { versesHere } = await import('./anchor');
        const byKey = new Map([['JOL 4:1', { verse: 1 }], ['JOL 4:2', { verse: 2 }]]);
        expect(versesHere({ ref: 'JOL 3:1-4:2' } as GilyonItem, byKey)).toEqual({ first: 0, last: 2 });
        expect(versesHere({ ref: 'JOL 4:1-8' } as GilyonItem, byKey)).toEqual({ first: 1, last: 999 });
        expect(versesHere({ ref: 'JOL 3:1' } as GilyonItem, byKey)).toBeNull();
    });
});

describe('the word card', () => {
    it('finds the words that carry meaning behind a word, else the others', async () => {
        const { lexemesAt } = await import('./wordcard');
        const { parseLinks } = await import('../reader/partAlignments');
        // "In the beginning": the prefix on "In", both on "the".
        const v = {
            key: 'GEN 1:1',
            position: 0,
            source: {
                units: [['', '', '', 0], ['', '', '', 1], ['', '', '', 2]],
                tokens: [['010010010011', '0871a', 0, 0], ['010010010012', '7225', 1, 1], ['010010010021', '1537+4053', 1, 2]]
            },
            links: parseLinks('0:0-1 1:1-2 2:3')
        } as unknown as import('../reader/partAlignments').PartsVerseLinks;
        const parts = { edition: { edition: 'e', file: '', verseMap: '', index: '_index' }, verses: new Map([[1, [v]]]) };
        expect(lexemesAt(parts, 1, 0, false)).toEqual(['hbo:0871a']);
        expect(lexemesAt(parts, 1, 2, false)).toEqual(['hbo:7225']);
        expect(lexemesAt(parts, 1, 3, true)).toEqual(['grc:1537', 'grc:4053']);
        expect(lexemesAt(parts, 1, 9, false)).toEqual([]);
    });

    it('says each meaning once, and nothing without an entry', async () => {
        const { entryFrom, cardHtml } = await import('./wordcard');
        const sense = (gloss: string) => ({ lemma: 'רֵאשִׁית', transliteration: 're.shit', gloss });
        const e = entryFrom('hbo:7225', [sense('first'), sense('first'), sense('<best>')], ['anfang', 'b', 'c', 'd', 'e', 'f'])!;
        expect(e.glosses).toEqual(['first', '<best>']);
        expect(e.renderings).toHaveLength(5);
        expect(entryFrom('hbo:0871a', null, ['in'])).toBeNull();
        const labels = { meanings: 'M', renderings: 'R', none: 'None', failed: '', loading: '', close: '', prev: '', next: '' };
        expect(cardHtml([e], labels, 'deu')).toContain('first · &lt;best&gt;');
        expect(cardHtml([e], labels, 'deu')).toContain('STEPBible.org');
        expect(cardHtml([], labels, 'deu')).toBe('<div>None</div>');
    });
});
