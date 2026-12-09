import { describe, expect, it } from 'vitest';
import { compactView, encodeSpan, foldWords, parseLinks, positionsOfWords, type PartsVerseLinks } from './partAlignments';

// Mark 1:1 in Louis Segond, as part-alignments' card prints it.
const mrk: PartsVerseLinks = {
    key: 'MRK 1:1',
    position: 0,
    source: {
        units: [
            ['410010010011', 'stem', 'Ἀρχ', 0],
            ['410010010012', 'ending', 'ὴ', 0],
            ['410010010021', 'stem', 'τοῦ', 1],
            ['410010010031', 'stem', 'εὐαγγελί', 2],
            ['410010010032', 'ending', 'ου', 2],
            ['410010010041', 'stem', 'Ἰησοῦ', 3],
            ['410010010051', 'stem', 'Χριστ', 4],
            ['410010010052', 'ending', 'οῦ', 4],
            ['410010010061', 'stem', 'Υἱ', 5],
            ['410010010062', 'ending', 'οῦ', 5],
            ['410010010071', 'stem', 'Θε', 6],
            ['410010010072', 'ending', 'οῦ', 6]
        ],
        tokens: [
            ['41001001001', '746', 1, 0],
            ['41001001002', '3588', 0, 2],
            ['41001001003', '2098', 1, 3],
            ['41001001004', '2424', 1, 5],
            ['41001001005', '5547', 1, 6],
            ['41001001006', '5207', 1, 8],
            ['41001001007', '2316', 1, 10]
        ]
    },
    links: parseLinks('0:0 2:1-2 3:3 4:3-4 5:5 6:6 7:6 8:7 9:8 10:9')
};

describe('part-alignments', () => {
    it('folds parts into whole words as the card shows', () => {
        // Ἀρχὴ → Commencement, τοῦ → de l, εὐαγγελίου → Évangile de, …, Υἱοῦ → Fils de
        expect(foldWords(mrk)).toEqual([[0], [1, 2], [3, 4], [5], [6], [7, 8], [9]]);
    });

    it('gives the word view in compact shape, function words apart', () => {
        expect(compactView(mrk)).toEqual({
            compact: '0:0 1:3-4 2:5 3:6 4:7-8 5:9',
            fn: '0:1-2',
            lexemes: ['746', '2098', '2424', '5547', '5207', '2316'],
            fnLexemes: ['3588']
        });
    });

    it('finds the target words of source words, Gilyon ids too', () => {
        expect(positionsOfWords(mrk, ['n41001001006'])).toEqual([7, 8]);
        expect(positionsOfWords(mrk, ['41001001003', '41001001004'])).toEqual([3, 4, 5]);
        expect(positionsOfWords(mrk, ['n99999999999'])).toEqual([]);
    });

    it('reads and writes spans', () => {
        expect(parseLinks('0:1 1:_ 2:3,5-6 x')).toEqual(new Map([[0, [1]], [2, [3, 5, 6]]]));
        expect(encodeSpan([1, 2, 3, 5, 7, 8])).toBe('1-3,5,7-8');
    });
});
