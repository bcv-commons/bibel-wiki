import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    alignVerseTokens,
    chapterFingerprint,
    decodeSourceKey,
    decodeSpan,
    displayPieces,
    FN_ORDINAL_BASE,
    getChapterAlignment,
    layerCredit,
    parseCompactString,
    parseFingerprints,
    sourceKey,
    tokensForVerse,
    verseHasOrdinal
} from './wordAlignment';
import { chapterVerses } from '../sofria';
import { helloaoToSofria } from '../sofria/convert';
import { LSG_3JN_1 } from '../sofria/__fixtures__/helloao';

const lsg = chapterVerses(helloaoToSofria(LSG_3JN_1, '3JN', { lang: 'fra', abbr: 'fra_lsg' }));

describe('chapterFingerprint', () => {
    it("matches compact-alignments' reference digest (fra_lsg 3JN 1: 0848eefc…)", async () => {
        expect(await chapterFingerprint(1, lsg)).toBe('0848e');
    });

    it('changes with a single word', async () => {
        const edited = lsg.map((v) => (v.num === 1 ? { ...v, text: v.text.replace('ancien', 'aîné') } : v));
        expect(edited[0].text).toContain('aîné');
        expect(await chapterFingerprint(1, edited)).not.toBe('0848e');
    });

    it('counts a range verse under its first number, and ignores punctuation and digits', async () => {
        const a = [{ label: '4-5', num: 4, text: 'Un, deux 12 trois.' }];
        const b = [{ label: '4', num: 4, text: 'un deux trois' }];
        expect(await chapterFingerprint(2, a)).not.toBe(await chapterFingerprint(2, b)); // case matters
        const c = [{ label: '4', num: 4, text: 'Un deux trois' }];
        expect(await chapterFingerprint(2, a)).toBe(await chapterFingerprint(2, c));
    });

    it('is null for a chapter with no tokens', async () => {
        expect(await chapterFingerprint(1, [{ label: '1', num: 1, text: '12 —' }])).toBeNull();
    });
});

describe('parseFingerprints', () => {
    it('reads file hash and chapter fingerprints, "n:" restarting the sequence', () => {
        const editions = parseFingerprints(
            'eng_BSB RUT 44f46079 2026-10-12 262a1 8a8c3 ccd3c 8f71d\neng_BSB JOL abcdef12 2026-10-12 aaaaa 3:bbbbb ccccc\nENGWEB RUT 11111111 2026-10-14 99999\n'
        );
        expect([...editions.keys()]).toEqual(['eng_BSB', 'ENGWEB']);
        const books = editions.get('eng_BSB')!;
        expect(books.get('RUT')).toEqual({
            fileHash: '44f46079',
            chapters: new Map([[1, '262a1'], [2, '8a8c3'], [3, 'ccd3c'], [4, '8f71d']])
        });
        expect([...books.get('JOL')!.chapters]).toEqual([[1, 'aaaaa'], [3, 'bbbbb'], [4, 'ccccc']]);
    });
});

describe('alignment strings (compact and full-alignment layers)', () => {
    it('decodes every span form; ! and ~ give no positions', () => {
        expect(decodeSpan('5')).toEqual([5]);
        expect(decodeSpan('5-7')).toEqual([5, 6, 7]);
        expect(decodeSpan('5,9')).toEqual([5, 9]);
        expect(decodeSpan('1,4-5')).toEqual([1, 4, 5]);
        expect(decodeSpan('L3,1,2')).toEqual([3, 1, 2]);
        expect(decodeSpan('!')).toEqual([]);
        expect(decodeSpan('~')).toEqual([]);
    });

    it('keeps only links, skipping decision-list entries', () => {
        // JHN 3:16 fn channel of eng_BSB+manual+bsb-tables, and a main string with a list entry
        expect([...parseCompactString('0:2 1:0 3:4 !5 u2@0,6@9 +1>5,10')]).toEqual([[0, '2'], [1, '0'], [3, '4']]);
        expect([...parseCompactString('0:24 1:19-23 e6')]).toEqual([[0, '24'], [1, '19-23']]);
    });

    it('aligns function words in their own ordinal range', () => {
        const map = alignVerseTokens(43, 3, 16, { compact: '0:3 4:10-12', fn: '0:2 !5' }, 30);
        expect(map.get(3)).toEqual([sourceKey(43, 3, 16, 0)]);
        expect(map.get(11)).toEqual([sourceKey(43, 3, 16, 4)]);
        expect(map.get(2)).toEqual([sourceKey(43, 3, 16, FN_ORDINAL_BASE)]);
        expect(decodeSourceKey(sourceKey(43, 3, 16, FN_ORDINAL_BASE + 12))).toEqual({ bookId: 43, chapter: 3, verse: 16, ordinal: FN_ORDINAL_BASE + 12 });
        expect(verseHasOrdinal({ compact: '0:3', fn: '2:7' }, FN_ORDINAL_BASE + 2)).toBe(true);
        expect(verseHasOrdinal({ compact: '0:3', fn: '2:7' }, 2)).toBe(false);
    });

    it('credits a layer with its licence', () => {
        expect(layerCredit({ id: 'x', kind: 'manual', source: 'clear', license: 'CC-BY-4.0' })).toBe('Clear Bible (CC BY 4.0)');
        expect(layerCredit({ id: 'x', kind: 'manual', source: 'door43', license: 'CC-BY-SA-4.0' })).toBe('unfoldingWord® / Door43 contributors (CC BY-SA 4.0)');
        expect(layerCredit({ id: 'x', kind: 'manual', source: 'bsb-tables', license: 'CC0-1.0' })).toBe('Berean Standard Bible translation tables (CC0 1.0)');
        expect(layerCredit({ id: 'x', kind: 'manual', source: 'sword', license: 'Public Domain' })).toBe('SWORD');
    });
});

describe('displayPieces / tokensForVerse (tokenizer v2 positions)', () => {
    it('rejoins to the text; punctuation, digits and spaces carry no token', () => {
        const pieces = displayPieces('Jésus dit: 3 fois «non».');
        expect(pieces.map((p) => p.text).join('')).toBe('Jésus dit: 3 fois «non».');
        expect(pieces.filter((p) => p.tokens.length).map((p) => [p.text, p.tokens])).toEqual([
            ['Jésus', [0]],
            ['dit', [1]],
            ['fois', [2]],
            ['non', [3]]
        ]);
    });

    it('splits Han text one piece per character, as the tokenizer counts it', () => {
        const pieces = displayPieces('神爱世人。');
        expect(pieces.map((p) => [p.text, p.tokens])).toEqual([
            ['神', [0]],
            ['爱', [1]],
            ['世', [2]],
            ['人', [3]],
            ['。', []]
        ]);
    });

    it('keeps combining marks in the displayed word (stripped only for counting)', () => {
        const text = 'בְּרֵאשִׁית בָּרָא';
        const pieces = displayPieces(text);
        expect(pieces.map((p) => p.text).join('')).toBe(text.normalize('NFC'));
        expect(pieces.filter((p) => p.tokens.length).map((p) => p.tokens)).toEqual([[0], [1]]);
    });

    it('marks pieces whose tokens are aligned', () => {
        const out = tokensForVerse('a b c', new Map([[1, [42]]]));
        expect(out.map((t) => t.wordIds)).toEqual([null, null, [42], null, null]);
    });
});

describe('getChapterAlignment (verified edition lookup)', () => {
    afterEach(() => vi.unstubAllGlobals());

    // Book 64 = 3JN. Two verses of two source words each, every word one
    // content part. part-alignments has two editions; only <iso>_lsg's
    // published chapter 1 is `lsgFp`.
    const parts = {
        '3JN 1:1': { units: [['640010010011', 'stem', 'a', 0], ['640010010021', 'stem', 'b', 1]], tokens: [['64001001001', '1', 1, 0], ['64001001002', '2', 1, 1]] },
        '3JN 1:2': { units: [['640010020011', 'stem', 'c', 0], ['640010020021', 'stem', 'd', 1]], tokens: [['64001002001', '3', 1, 0], ['64001002002', '4', 1, 1]] }
    };
    const PA = 'bcv-commons/part-alignments/resolve/main';
    // The index as published since 2026-12-10: tokens and each unit's token.
    const split = Object.fromEntries(
        Object.entries(parts).map(([k, v]) => [k, { tokens: v.tokens, unit_token: v.units.map((u) => u[3]) }])
    );
    const ok = (body: unknown) => ({ ok: true, json: async () => body, text: async () => String(body) });

    function stubHub(iso: string, lsgFp: string, otherFp = '99999', more: (url: string) => unknown = () => null) {
        const calls: string[] = [];
        vi.stubGlobal('fetch', async (url: string) => {
            calls.push(url);
            const extra = more(url);
            if (extra) return extra;
            const dir = `f/${iso}`;
            if (url.includes(PA) && url.endsWith(`/${dir}/_editions.json`)) {
                const e = { verse_map: '_versification_eng.json', tokenizer_version: 3, index: '_index' };
                return ok({ [`${iso}_lsg`]: e, [`${iso}_other`]: e });
            }
            if (url.includes(PA) && url.endsWith(`/${dir}/_fingerprints.txt`))
                return ok(`${iso}_other 3JN 11111111 2026-10-12 ${otherFp}\n${iso}_lsg 3JN 6e149a85 2026-10-12 ${lsgFp}\n`);
            if (url.endsWith(`${PA}/_index/3JN.json`)) return ok(split);
            if (url.endsWith(`${PA}/_index/_versification_eng.json`)) return ok({ map: {} });
            if (url.endsWith(`${PA}/${dir}/${iso}_lsg/3JN_6e149a85.json`)) return ok(['0:1', '1:0']);
            if (url.endsWith(`${PA}/${dir}/${iso}_other/3JN_11111111.json`)) return ok(['9:9', '9:9']);
            return { ok: false };
        });
        return calls;
    }

    async function fresh() {
        vi.resetModules(); // the modules cache per language and per file
        return import('./wordAlignment');
    }

    it('uses the edition whose published chapter fingerprint equals ours', async () => {
        const calls = stubHub('fra', '0848e');
        const al = await (await fresh()).getChapterAlignment('fra', lsg, null, 64, 1);
        expect(al?.verses.get(1)).toEqual({ compact: '0:1' });
        expect(al?.verses.get(2)).toEqual({ compact: '1:0' });
        expect(al?.layer).toBeNull();
        expect(al?.edition).toBe('fra_lsg');
        // one fingerprint file for the whole language, no folder listing
        expect(calls.filter((u) => u.includes(PA) && u.includes('_fingerprints.txt'))).toHaveLength(1);
        expect(calls.some((u) => u.includes('/api/'))).toBe(false);
    });

    it('lets the source edition decide when several editions have our text', async () => {
        stubHub('frb', '0848e', '0848e');
        expect((await (await fresh()).getChapterAlignment('frb', lsg, 'lsg', 64, 1))?.verses.get(1)).toEqual({ compact: '0:1' });
    });

    it('gives nothing for a language without alignments (404)', async () => {
        stubHub('frd', '0848e');
        expect(await (await fresh()).getChapterAlignment('xyz', lsg, null, 64, 1)).toBeNull();
    });

    it('gives nothing for an edition it has no verse map for', async () => {
        vi.stubGlobal('fetch', async (url: string) =>
            url.endsWith('/f/fre/_editions.json')
                ? ok({})
                : url.endsWith('/f/fre/_fingerprints.txt')
                  ? ok('fre_lsg 3JN 6e149a85 2026-10-12 0848e\n')
                  : { ok: false }
        );
        expect(await (await fresh()).getChapterAlignment('fre', lsg, null, 64, 1)).toBeNull();
    });

    it('applies the edition’s verse map', async () => {
        stubHub('frm', '0848e', '99999', (url) =>
            url.endsWith('/_index/_versification_eng.json') ? ok({ map: { '3JN 1:2': '3JN 1:1', '3JN 1:1': '3JN 1:title' } }) : null
        );
        const al = await (await fresh()).getChapterAlignment('frm', lsg, null, 64, 1);
        // key 1:2's links are the edition's verse 1; key 1:1 has no verse there
        expect(al?.verses.get(1)).toEqual({ compact: '1:0' });
        expect(al?.verses.has(2)).toBe(false);
    });

    it('prefers a full-alignment layer of exactly that file, CC0 before CC BY', async () => {
        const layer = (license: string, books: Record<string, string>) => ({ edition: 'frf_lsg', source: license === 'CC0-1.0' ? 'bsb-tables' : 'clear', license, books });
        stubHub('frf', '0848e', '99999', (url) => {
            if (url.includes('full-alignments-manual/resolve/main/manifest.json'))
                return ok({
                    languages: {
                        frf: {
                            layers: {
                                'frf_lsg+manual+clear': layer('CC-BY-4.0', { '3JN': '3JN_6e149a85.json' }),
                                'frf_lsg+manual+tables': layer('CC0-1.0', { '3JN': '3JN_6e149a85.json' }),
                                'frf_lsg+manual+old': layer('CC0-1.0', { '3JN': '3JN_00000000.json' })
                            }
                        }
                    }
                });
            if (url.endsWith('/f/frf/frf_lsg+manual+tables/3JN_6e149a85.json')) return ok(['0:1-2', '']);
            if (url.endsWith('/f/frf/frf_lsg+manual+tables/3JN_6e149a85.meta.json')) return ok({ fn: ['0:3 !1', ''] });
            return null;
        });
        const al = await (await fresh()).getChapterAlignment('frf', lsg, null, 64, 1);
        expect(al?.layer).toEqual({ id: 'frf_lsg+manual+tables', kind: 'manual', source: 'bsb-tables', license: 'CC0-1.0' });
        expect(al?.verses.get(1)).toEqual({ compact: '0:1-2', fn: '0:3 !1' });
        // verse 2 is empty in the layer: the statistical alignment fills it
        expect(al?.verses.get(2)).toEqual({ compact: '1:0' });
    });

    it('uses a text that only has a full alignment (a "<dataset>/<layer id>" line of the fingerprints)', async () => {
        const layerId = 'frg_glt+manual+door43';
        const dataset = 'full-alignments-manual-sa';
        vi.stubGlobal('fetch', async (url: string) => {
            if (url.includes(PA) && url.endsWith('/f/frg/_fingerprints.txt'))
                return ok(`${dataset}/${layerId} 3JN 6e149a85 2026-10-16 0848e\n`);
            if (url.endsWith(`${PA}/_index/3JN.json`)) return ok(split);
            if (url.includes(`/bcv-commons/${dataset}/resolve/main/manifest.json`))
                return ok({ languages: { frg: { layers: { [layerId]: { edition: 'frg_glt', source: 'door43', license: 'CC-BY-SA-4.0', books: { '3JN': '3JN_6e149a85.json' } } } } } });
            if (url.endsWith(`/${dataset}/resolve/main/f/frg/${layerId}/3JN_6e149a85.json`)) return ok(['0:1', '1:0']);
            if (url.endsWith(`/${dataset}/resolve/main/f/frg/${layerId}/3JN_6e149a85.meta.json`)) return ok({ fn: null });
            return { ok: false };
        });
        const al = await (await fresh()).getChapterAlignment('frg', lsg, null, 64, 1);
        expect(al?.edition).toBe('frg_glt');
        expect(al?.layer).toEqual({ id: layerId, kind: 'manual', source: 'door43', license: 'CC-BY-SA-4.0' });
        expect(al?.verses.get(1)).toEqual({ compact: '0:1' });
    });

    it('ignores a layer-only line from a dataset we do not use', async () => {
        vi.stubGlobal('fetch', async (url: string) =>
            url.endsWith('/f/frh/_fingerprints.txt') && url.includes(PA)
                ? ok('some-other-dataset/x+manual+y 3JN 6e149a85 2026-10-16 0848e\n')
                : { ok: false }
        );
        expect(await (await fresh()).getChapterAlignment('frh', lsg, null, 64, 1)).toBeNull();
    });

    it('gives nothing when no edition has exactly our text', async () => {
        stubHub('frc', 'fffff');
        expect(await (await fresh()).getChapterAlignment('frc', lsg, 'lsg', 64, 1)).toBeNull();
    });
});

describe('the split parts index (2026-12-10)', () => {
    it('folds to the same words as the one-file index', async () => {
        const { fromSplitIndex, foldWords, parseLinks } = await import('./partAlignments');
        const old = {
            units: [
                ['430010010011', 'particle', 'Ἐν', 0],
                ['430010010021', 'stem', 'ἀρχ', 1],
                ['430010010022', 'ending', 'ῇ', 1]
            ] as [string, string, string, number][],
            tokens: [
                ['43001001001', 'G1722', 0, 0],
                ['43001001002', 'G746', 1, 1]
            ] as [string, string, number, number][]
        };
        const split = fromSplitIndex({ 'JHN 1:1': { tokens: old.tokens, unit_token: [0, 1, 1] } })!;
        const links = parseLinks('0:0 1:1 2:2');
        const v = (source: typeof old) => ({ key: 'JHN 1:1', position: 0, source, links });
        expect(foldWords(v(split['JHN 1:1']))).toEqual(foldWords(v(old)));
        expect(fromSplitIndex({ 'JHN 1:1': { tokens: [] } as never })).toBeNull();
    });
});
