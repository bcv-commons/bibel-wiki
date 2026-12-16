/**
 * Word-level alignment between two translations' own texts — ported from
 * example/interlinear/web-app's src/lib/server/compactAlignments.ts +
 * src/lib/server/alignment.ts, merged into one client-side module (the
 * source dataset is public static JSON on the Hugging Face Hub, fetchable
 * with plain `fetch` — no server/SDK needed, so this runs the same in a
 * static-output Astro build the example app's own SvelteKit server route
 * did) and reworked to drop shoresh as a dependency (see below).
 *
 * Drives the parallel view's "hover a word, see its aligned counterpart
 * highlighted in the other panel" feature. The data is bcv-commons/
 * part-alignments (bcv-commons/anaf; it replaced compact-alignments, frozen
 * since 2026-11-23), read in partAlignments.ts and folded here to the
 * whole-word view, plus the full-alignment layers. A translation with no
 * published alignment gets `null`/no-highlight rather than an error, by
 * design.
 *
 * Which edition's alignment belongs to the text on screen is VERIFIED, never
 * guessed: alignment positions index the exact tokens of one text, so an
 * alignment computed for a different edition (or an older printing of the
 * same one) produces confident-looking but WRONG matches. The displayed
 * chapter is fingerprinted from the same verse text the panel shows
 * (`chapterVerses`, bibles' extraction rule; text fingerprint v1 on
 * tokenizer v3, vendored under ../sofria/vendor/verse-text) and the edition
 * whose published fingerprint for this book/chapter is the same is used —
 * the source's own edition id (helloAO/DBT id, PKF docSet such as `ind_C01`)
 * only breaks a tie. No match: no alignment, plain text. See
 * partAlignments.ts.
 *
 * Deliberately shoresh-free: the example app matched translation tokens to
 * shoresh's own Hebrew/Greek word ids by walking both word lists in lockstep
 * and comparing Strong's numbers, all-or-nothing per verse on any mismatch —
 * fragile, since shoresh isn't the same pipeline the alignments' own
 * source index was built against, and a single mismatched word blanked out
 * an entire verse for BOTH panels. That reconciliation step was never
 * actually necessary: every edition's `compact` string already references
 * positions in the SAME shared per-book source index, so two independent
 * editions' `srcOrdinal`s for one verse are already directly comparable —
 * `sourceKey()` below just packages (book, chapter, verse, ordinal) as the
 * shared match key, no shoresh reconciliation required. Shoresh now only
 * powers the optional "Original" text panel (ParallelView.svelte's own
 * left-language choice), plus — see `matchOriginalWordAtOrdinal` below —
 * showing which original word a CLICKED highlighted token aligns to. That
 * click path still does a scoped, single-verse version of the old Strong's-
 * number walk, but only on demand for the one verse clicked, so a mismatch
 * there just means "no original word shown for this click", never the
 * wider hover-highlight breakage the old always-on version risked. Once
 * shoresh grows a real per-word lexicon endpoint (not built yet — see
 * shoresh.ts's header comment), clicking can additionally fetch grammar/
 * gloss detail for the word this resolves to.
 */

import { getBookById, type Book } from '../bw/bible-books';
import { draftFor, fetchDraftAlignment, isPublishedChapter, matchingVerses } from '../bw/drafts';
import type { ChapterVerse } from '../sofria';
import { tokenize } from '../sofria/vendor/verse-text/tokenize.js';
import {
    chapterFingerprint,
    compactView,
    decodeSpan,
    findLayerOnlyEditions,
    getChapterParts,
    partsIndex
} from './partAlignments';

export { tokenize };
export { chapterFingerprint, decodeSpan, parseFingerprints } from './partAlignments';

/** Full-alignment datasets, best first: hand-made (the share-alike Door43
 *  layers are a dataset of their own), then model-checked. Same paths and
 *  file names as part-alignments (a layer folder per edition). Licences
 *  needing attribution are credited in the parallel view (layerCredit). */
const FULL_LAYER_DATASETS = [
    'https://huggingface.co/datasets/bcv-commons/full-alignments-manual/resolve/main',
    'https://huggingface.co/datasets/bcv-commons/full-alignments-manual-sa/resolve/main',
    'https://huggingface.co/datasets/bcv-commons/full-alignments-llm/resolve/main'
];
/** Function-word ordinals (`_index/<BOOK>_fn.json`, full-alignment layers'
 *  `fn` channel) share one ordinal space with content ordinals, offset by this. */
export const FN_ORDINAL_BASE = 500;

/** A stable key for one source-word slot in a specific verse — a position in
 *  the published `_index/` sequence (content ordinal, or FN_ORDINAL_BASE +
 *  function-word ordinal), not a shoresh word id. */
export function sourceKey(bookId: number, chapter: number, verse: number, ordinal: number): number {
    return bookId * 1_000_000_000 + chapter * 1_000_000 + verse * 1000 + ordinal;
}

export function verseOfSourceKey(key: number): number {
    return Math.floor(key / 1000) % 1000;
}

export interface SourceKeyRef {
    bookId: number;
    chapter: number;
    verse: number;
    ordinal: number;
}

export function decodeSourceKey(key: number): SourceKeyRef {
    return {
        bookId: Math.floor(key / 1_000_000_000),
        chapter: Math.floor(key / 1_000_000) % 1000,
        verse: Math.floor(key / 1000) % 1000,
        ordinal: key % 1000
    };
}

const cachedFetch = <T>(cache: Map<string, Promise<T | null>>, key: string, load: () => Promise<T | null>) => {
    let p = cache.get(key);
    if (!p) {
        p = load().catch(() => null);
        cache.set(key, p);
    }
    return p;
};

/** One verse's source lexemes in ordinal order (content words; `fn`: the
 *  function words), from part-alignments' index of the book. Keyed by the
 *  source text's verse numbers. */
export async function getVerseLexemes(bookCode: string, chapter: number, verse: number, fn = false): Promise<string[] | null> {
    const v = (await partsIndex(bookCode))?.[`${bookCode} ${chapter}:${verse}`];
    return v ? v.tokens.filter((t) => (t[2] === 1) !== fn).map((t) => t[1]) : null;
}

const jsonCache = new Map<string, Promise<any>>();
const fetchJson = (url: string) =>
    cachedFetch(jsonCache, url, async () => {
        const response = await fetch(url);
        return response.ok ? response.json() : null;
    });

/** A full-alignment layer of an edition (`<edition>+manual+clear`, …). */
export interface AlignmentLayer {
    id: string;
    /** "manual" (made by people) or "llm" (model-checked). */
    kind: 'manual' | 'llm';
    /** Who made it: "clear", "bsb-tables", "helfi", "sword", or the model. */
    source: string;
    license: string | null;
}

interface LayerManifestEntry {
    books: Record<string, string>;
    edition: string;
    license?: string | null;
    source: string;
}

const OPEN_LICENSES = new Set(['CC0-1.0', 'Public Domain']);

/** The best full-alignment layer built on exactly this book file of `edition`
 *  (the manifest names the same `<BOOK>_<hash>.json`), with its dataset URL. */
function layerFromManifest(id: string, l: LayerManifestEntry): AlignmentLayer {
    return { id, kind: id.includes('+llm+') ? 'llm' : 'manual', source: l.source, license: l.license ?? null };
}

/** A `<dataset>/<layer id>` line of the fingerprint map: an edition with only
 *  a full-alignment layer. Only datasets we use, and only a layer the
 *  dataset's manifest lists with this very book file (licence included). */
async function layerOnlyEdition(
    iso: string,
    entry: string,
    file: string,
    bookCode: string
): Promise<{ base: string; layer: AlignmentLayer; edition: string } | null> {
    const [dataset, id] = entry.split('/');
    const base = FULL_LAYER_DATASETS.find((b) => b.includes(`/bcv-commons/${dataset}/`));
    if (!base) return null;
    const l: LayerManifestEntry | undefined = (await fetchJson(`${base}/manifest.json`))?.languages?.[iso]?.layers?.[id];
    if (!l || l.books?.[bookCode] !== file) return null;
    return { base, layer: layerFromManifest(id, l), edition: l.edition };
}

async function findFullLayer(
    iso: string,
    edition: string,
    file: string,
    bookCode: string
): Promise<{ base: string; layer: AlignmentLayer } | null> {
    for (const base of FULL_LAYER_DATASETS) {
        const manifest = await fetchJson(`${base}/manifest.json`);
        const layers = Object.entries<LayerManifestEntry>(manifest?.languages?.[iso]?.layers ?? {})
            .filter(([, l]) => l.edition === edition && l.books?.[bookCode] === file)
            // Public-domain and CC0 layers first: nothing to attribute.
            .sort(([, a], [, b]) => Number(OPEN_LICENSES.has(b.license ?? '')) - Number(OPEN_LICENSES.has(a.license ?? '')));
        if (layers.length) {
            const [id, l] = layers[0];
            return { base, layer: layerFromManifest(id, l) };
        }
    }
    return null;
}

const LAYER_SOURCES: Record<string, string> = {
    clear: 'Clear Bible',
    'bsb-tables': 'Berean Standard Bible translation tables',
    helfi: 'HELFI, University of Helsinki',
    sword: 'SWORD',
    'global-tanakh': 'Global Tanakh drafts (CC0)',
    door43: 'unfoldingWord® / Door43 contributors'
};

/** Who made a layer, with its licence: the credit a CC BY layer requires. */
export function layerCredit(layer: AlignmentLayer): string {
    const who = LAYER_SOURCES[layer.source] ?? layer.source;
    // "CC-BY-SA-4.0" -> "CC BY-SA 4.0"
    const name = layer.license?.replace(/^CC-/, 'CC ').replace(/-(\d)/, ' $1');
    const license = name && layer.license !== 'Public Domain' ? ` (${name})` : '';
    // A draft's alignment is the draft's own, made with it by script and
    // agents and reviewed with the text: no model check to speak of.
    if (layer.source === 'global-tanakh') return who;
    return layer.kind === 'llm' ? `${who}, model-checked` : `${who}${license}`;
}

export interface VerseAlignment {
    /** Content words: "srcOrdinal:targetSpan ..." for this verse (may be ""). */
    compact: string;
    /** Function words (full-alignment layers only): "fnOrdinal:targetSpan ...". */
    fn?: string;
}

export interface ChapterAlignment {
    verses: Map<number, VerseAlignment>;
    edition: string;
    /** The full-alignment layer used, or null for the statistical compact file. */
    layer: AlignmentLayer | null;
}

/**
 * One chapter's alignment strings for the text a panel shows, keyed by verse
 * number — only when a published edition's text of this chapter is verified
 * identical to `verses` (see partAlignments.ts); null otherwise, and callers
 * render plain, unaligned text. `hint` is the source's own edition id
 * (chapter-doc's `getChapterSource().id`), which breaks ties.
 *
 * The statistical alignment comes from part-alignments, folded to whole
 * words (`compactView`): content words by their rank, function words by
 * theirs, the edition's verse map applied. A full alignment of that same
 * text (hand-made where one exists) replaces it verse by verse: same shape,
 * function words in its `.meta.json` `fn` channel. Some texts have only a
 * full alignment (Finnish HELFI, the Door43 GLTs); part-alignments'
 * fingerprints list those too, as "<dataset>/<layer id>" lines.
 */
export async function getChapterAlignment(
    iso: string,
    verses: ChapterVerse[],
    hint: string | null,
    bookId: number,
    chapter: number
): Promise<ChapterAlignment | null> {
    const book: Book | undefined = getBookById(bookId);
    if (!book) return null;
    const bookCode = book.code;

    // A draft text (drafts.ts) brings its own alignment, made for exactly
    // its text: the `.align` beside the chapter, checked against the text by
    // its checksum, and each verse against the text on screen.
    // A chapter of a published text joined with a draft (drafts.toml
    // [draft.published]) is aligned like any published Bible of its
    // language: found among the language's editions by its fingerprint.
    const draft = draftFor(iso);
    const published = !!draft && isPublishedChapter(draft, bookCode, chapter);
    const alignIso = published ? draft!.language : iso;
    if (draft && !published) {
        const al = await fetchDraftAlignment(draft, bookCode, chapter);
        if (!al) return null;
        // Only verses shown exactly as aligned (poetry: its lines joined).
        const same = matchingVerses(al, verses);
        const result = new Map<number, VerseAlignment>();
        for (const [verse, links] of al.verses) if (same.has(verse)) result.set(verse, links);
        if (!result.size) return null;
        // Made by people throughout, else by script and agents.
        const kind = al.profiles.length && al.profiles.every((p) => p.includes('h')) ? 'manual' : 'llm';
        return {
            verses: result,
            edition: draft.code,
            layer: { id: `${draft.code}+${kind}+global-tanakh`, kind, source: 'global-tanakh', license: 'CC0-1.0' }
        };
    }

    const parts = await getChapterParts(alignIso, bookCode, chapter, verses, hint);
    if (parts) {
        const { edition, file } = parts.edition;
        const full = await findFullLayer(alignIso, edition, file, bookCode).catch(() => null);
        const folder = full ? `${full.base}/${alignIso[0]}/${alignIso}/${full.layer.id}` : null;
        const [main, meta] = folder
            ? await Promise.all([
                  fetchJson(`${folder}/${file}`) as Promise<string[] | null>,
                  fetchJson(`${folder}/${file.replace(/\.json$/, '.meta.json')}`) as Promise<{ fn?: string[] | null } | null>
              ])
            : [null, null];
        const result = new Map<number, VerseAlignment>();
        for (const [verse, list] of parts.verses) {
            // A verse the edition makes of two source verses keeps the first:
            // ordinals count within one source verse.
            const v = list[0];
            // (A full alignment's positions don't know of a title before the
            // verse's first word.)
            const titled = parts.titled?.has(verse);
            const layerMain = titled ? undefined : main?.[v.position];
            const layerFn = titled ? undefined : meta?.fn?.[v.position];
            if (layerMain || layerFn) {
                result.set(verse, layerFn ? { compact: layerMain ?? '', fn: layerFn } : { compact: layerMain ?? '' });
                continue;
            }
            // A layer can leave verses out (Clear's Hindi gold: 128 of 1533
            // Genesis verses); those take the statistical alignment.
            const view = compactView(v);
            result.set(verse, view.fn ? { compact: view.compact, fn: view.fn } : { compact: view.compact });
        }
        return { verses: result, edition, layer: full && main ? full.layer : null };
    }

    // A text with only a full alignment.
    const fp = await chapterFingerprint(chapter, verses);
    if (!fp) return null;
    for (const found of await findLayerOnlyEditions(alignIso, bookCode, chapter, fp)) {
        const full = await layerOnlyEdition(alignIso, found.edition, found.file, bookCode).catch(() => null);
        if (!full) continue;
        const folder = `${full.base}/${alignIso[0]}/${alignIso}/${full.layer.id}`;
        const [index, main, meta] = await Promise.all([
            partsIndex(bookCode),
            fetchJson(`${folder}/${found.file}`) as Promise<string[] | null>,
            fetchJson(`${folder}/${found.file.replace(/\.json$/, '.meta.json')}`) as Promise<{ fn?: string[] | null } | null>
        ]);
        if (!index || !main) continue;
        // No verse map is published for these texts: the source's verse
        // numbers are taken as theirs.
        const result = new Map<number, VerseAlignment>();
        Object.keys(index).forEach((ref, i) => {
            const match = /^\S+ (\d+):(\d+)$/.exec(ref);
            if (!match || Number(match[1]) !== chapter) return;
            const fn = meta?.fn?.[i];
            result.set(Number(match[2]), fn ? { compact: main[i] ?? '', fn } : { compact: main[i] ?? '' });
        });
        return { verses: result, edition: full.edition, layer: full.layer };
    }
    return null;
}

/**
 * A verse's text as display pieces, in order (rejoined they give the text
 * back), each with the target-token positions it covers — positions as
 * the alignments count them: tokenizer v3 (`tokenize`, vendored), where
 * a token is a run of letters/marks with combining marks stripped, and
 * unspaced scripts are split further (Han per character, Japanese at kana/
 * script boundaries, Myanmar per syllable). Such a split run is shown as one
 * piece per token; punctuation, digits and spaces are pieces with no token.
 */
export function displayPieces(text: string): Array<{ text: string; tokens: number[] }> {
    const out: Array<{ text: string; tokens: number[] }> = [];
    let next = 0;
    for (const run of text.normalize('NFC').match(/[\p{L}\p{M}]+|[^\p{L}\p{M}]+/gu) ?? []) {
        const toks = /[\p{L}\p{M}]/u.test(run) ? tokenize(run) : [];
        if (toks.length > 1 && toks.join('') === run) {
            for (const t of toks) out.push({ text: t, tokens: [next++] });
        } else {
            out.push({ text: run, tokens: toks.map(() => next++) });
        }
    }
    return out;
}

/** The links of one alignment string, source ordinal -> span. Other entries of
 *  full-alignment decision lists (`!6`, `u9@10`, `e6`, `+1>5`) are skipped. */
export function parseCompactString(compact: string): Map<number, string> {
    const pairs = new Map<number, string>();
    if (!compact) return pairs;
    for (const part of compact.split(' ')) {
        const m = /^(\d+):(.+)$/.exec(part);
        if (m) pairs.set(Number(m[1]), m[2]);
    }
    return pairs;
}

/**
 * Whether a verse's own `compact` string has an entry for `ordinal` — i.e.
 * whether THIS edition aligns that particular original-language word to
 * anything at all. Both sides of a comparison reference the exact same
 * per-verse ordinal sequence (the shared source index), so this single
 * membership check is the whole cross-panel confirmation: given the ordinal
 * a hovered token aligns to on one side, checking the OTHER side's compact
 * string for that same ordinal is both necessary and sufficient — no need
 * to rebuild or scan the other side's rendered tokens at all.
 */
export function compactHasOrdinal(compact: string, ordinal: number): boolean {
    return parseCompactString(compact).has(ordinal);
}

/** compactHasOrdinal over a verse's content and function-word strings. */
export function verseHasOrdinal(alignment: VerseAlignment | undefined, ordinal: number): boolean {
    if (!alignment) return false;
    return ordinal >= FN_ORDINAL_BASE
        ? !!alignment.fn && compactHasOrdinal(alignment.fn, ordinal - FN_ORDINAL_BASE)
        : compactHasOrdinal(alignment.compact, ordinal);
}

/**
 * Aligns one verse's target-language tokens to `sourceKey`s — purely from
 * the edition's own `compact` string, no shoresh/original-word lookup
 * involved (see module doc comment). Returns a map of target token index ->
 * the source key(s) aligned to it (only tokens with at least one alignment
 * appear). Out-of-bounds target spans (e.g. a translation edited since the
 * alignment was published) are skipped one-by-one, not treated as a reason
 * to abandon the whole verse — unlike the old shoresh-reconciliation
 * approach, nothing here can fail for the whole verse at once.
 */
export function alignVerseTokens(
    bookId: number,
    chapter: number,
    verse: number,
    alignment: VerseAlignment,
    targetTokenCount: number
): Map<number, number[]> {
    const result = new Map<number, number[]>();
    const add = (compact: string, base: number) => {
        for (const [ordinal, span] of parseCompactString(compact)) {
            const indices = decodeSpan(span);
            if (indices.some((i) => i < 0 || i >= targetTokenCount)) continue;
            const key = sourceKey(bookId, chapter, verse, base + ordinal);
            for (const i of indices) {
                const existing = result.get(i);
                if (existing) existing.push(key);
                else result.set(i, [key]);
            }
        }
    };
    add(alignment.compact, 0);
    if (alignment.fn) add(alignment.fn, FN_ORDINAL_BASE);
    return result;
}

export interface DisplayToken {
    text: string;
    wordIds: number[] | null;
    /** The verse's tokens this piece covers (tokenize positions). */
    positions?: number[];
}

/** Combines displayPieces + alignVerseTokens' result into the ordered
 *  render-ready piece list for one verse: every piece carries its text, and
 *  a piece covering aligned tokens carries their word ids. */
export function tokensForVerse(verseText: string, verseAlignment: Map<number, number[]>): DisplayToken[] {
    return displayPieces(verseText).map(({ text, tokens }) => {
        const ids = tokens.flatMap((i) => verseAlignment.get(i) ?? []);
        return { text, wordIds: ids.length ? [...new Set(ids)] : null, positions: tokens };
    });
}

/** Minimal shape this needs from a shoresh word — kept structural (not
 *  imported from shoresh.ts) so this module stays free of a shoresh
 *  dependency for everything EXCEPT this one on-click lookup. */
export interface OriginalWordLike {
    id: number;
    text: string;
    strongsCode: string | null;
}

/** Strips the H/G testament letter and any trailing lowercase sense-split
 *  letter from a Strong's-style code so it can be compared purely by lexeme
 *  number (e.g. "H1254a" -> 1254, "G3588" -> 3588, "6960a" -> 6960). */
function normalizeLexemeNumber(code: string): number {
    return parseInt(code.replace(/^[HG]/, '').replace(/[a-z]$/, ''), 10);
}

/**
 * Given one verse's original-language words (in order) and that same
 * verse's published lexeme sequence, finds which word corresponds to
 * `ordinal` — by walking both in lockstep from the start of the verse,
 * matching Strong's numbers. Same technique the old always-on hover-match
 * used to use for every verse; here it's scoped to a single verse and only
 * invoked on click of an already-highlighted token, so a mismatch just
 * means "no original word to show for this click" rather than risking any
 * wider breakage.
 */
export function matchOriginalWordAtOrdinal<T extends OriginalWordLike>(
    verseWords: T[],
    verseLexemes: string[],
    ordinal: number
): T | null {
    if (ordinal < 0 || ordinal >= verseLexemes.length) return null;
    let pointer = 0;
    let found: T | null = null;
    for (let i = 0; i <= ordinal; i++) {
        const targetLexeme = normalizeLexemeNumber(verseLexemes[i]);
        found = null;
        while (pointer < verseWords.length) {
            const word = verseWords[pointer];
            pointer++;
            if (word.strongsCode && normalizeLexemeNumber(word.strongsCode) === targetLexeme) {
                found = word;
                break;
            }
        }
        if (!found) return null;
    }
    return found;
}

/**
 * The reverse of `matchOriginalWordAtOrdinal`, and for a different purpose:
 * given one verse's original-language words and its published lexeme
 * sequence, builds the full word-id -> ordinal mapping in a single lockstep
 * pass. Used to answer "does hovering THIS original word have a published
 * ordinal at all, and if so which one" — needed because the original-
 * language panel is the one true "ground truth" side: unlike two
 * translations (each independently, possibly-wrongly aligned), a link from
 * the original text to a translation's compact string isn't a confirmation
 * between two fallible sources, it's a direct lookup. Stops (rather than
 * discarding everything found so far) at the first Strong's-number mismatch
 * — content words before the mismatch keep their real ordinal; words at or
 * after it simply don't appear in the returned map, so they just don't
 * highlight, no wider failure.
 */
export function buildWordOrdinalMap<T extends OriginalWordLike>(
    verseWords: T[],
    verseLexemes: string[]
): Map<number, number> {
    const map = new Map<number, number>();
    let pointer = 0;
    for (let ordinal = 0; ordinal < verseLexemes.length; ordinal++) {
        const targetLexeme = normalizeLexemeNumber(verseLexemes[ordinal]);
        let found = false;
        while (pointer < verseWords.length) {
            const word = verseWords[pointer];
            pointer++;
            if (word.strongsCode && normalizeLexemeNumber(word.strongsCode) === targetLexeme) {
                map.set(word.id, ordinal);
                found = true;
                break;
            }
        }
        if (!found) break;
    }
    return map;
}
