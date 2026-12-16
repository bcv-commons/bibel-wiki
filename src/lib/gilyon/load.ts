/**
 * Fetching Gilyon data for one chapter.
 *
 * The catalogue (config/gilyon.toml) lists its publishers; each publisher's
 * list names its collections with the books they cover and their languages.
 * For a chapter, only the collections covering its book are opened: their
 * manifest, then the chapter's annotation file and its body file in the
 * language chosen. Every file is checked against the checksum its manifest
 * gives, and one that does not match is left out (reported in the console).
 * Everything is fetched once per visit.
 *
 * Collections listed under [adapted] in the config are not in the
 * catalogue: their publisher keeps them in a format of its own, and an
 * adapter of bcv-commons/gilyon (vendor/) reads a whole book of them (or,
 * for a bcv-commons dataset, its one file; from HelloAO, the chapter) and
 * converts it in the browser. They are then read like the others, from
 * memory.
 */

import type { ChapterNumbers } from '../reader/partAlignments';
import { GILYON_ADAPTED, GILYON_CATALOGUE, GILYON_NEAR_LANGUAGES, type AdaptedConfig, type GilyonPrefs } from './config';
import { explicitMentions, hasContent, joinSpeeches, toItems, wordNames, type GilyonItem, type RawAnnotationFile, type RawBodyFile, forTranslators } from './model';
import { parseRef } from './refs';

/** One collection, as the catalogue describes it. */
export interface CollectionInfo {
    /** The last part of its address (eng_tsk). */
    key: string;
    id: string;
    manifest: string;
    title: Record<string, string>;
    license?: string;
    attribution?: string;
    /** Two-letter languages of its wording; empty when it has none (names
     *  only), which counts as every language. */
    languages: string[];
    books: string[];
    /** Read by an adapter (config [adapted]), not from the catalogue. */
    adapted?: AdaptedConfig;
}

interface Catalogue {
    collections: CollectionInfo[];
    /** Three-letter (the reader's) → two-letter language, from the catalogue. */
    twoLetter: Record<string, string>;
}

interface ManifestFile {
    path: string;
    books?: string[];
    ref?: string;
    sha256?: string;
    bodies?: Record<string, { path: string; sha256?: string }>;
}

interface Manifest {
    sourceLanguage?: string;
    /** A wording's language; `translation.status` "machine" when the whole
     *  wording is a machine translation. */
    languages?: Record<string, { dir?: string; translation?: { status?: string } }>;
    files: ManifestFile[];
}

export interface ChapterAnnotations {
    book: string;
    chapter: number;
    /** Two-letter language of the Bible shown, when the catalogue knows it. */
    lang: string | null;
    /** Collections covering this book (whether shown or not), for switches. */
    available: CollectionInfo[];
    /** The collections shown, by key. */
    shown: Map<string, CollectionInfo>;
    items: GilyonItem[];
    /** The part-alignments edition that placed items on words, if any. */
    aligned?: string;
    /** Entity → the words naming it explicitly in the chapter, for speakers'
     *  names in the Bible's own words (anchor.ts). */
    mentions?: Map<string, string[]>;
}

const cache = new Map<string, Promise<unknown>>();

async function sha256Hex(buf: ArrayBuffer): Promise<string | null> {
    if (typeof crypto === 'undefined' || !crypto.subtle) return null;
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** JSON from `url`, once per visit; null when it can't be had or its
 *  checksum is wrong. */
function getJson<T>(url: string, sha256?: string): Promise<T | null> {
    let p = cache.get(url) as Promise<T | null> | undefined;
    if (!p) {
        p = (async () => {
            try {
                const res = await fetch(url);
                if (!res.ok) return null;
                const buf = await res.arrayBuffer();
                if (sha256) {
                    const got = await sha256Hex(buf);
                    if (got && got !== sha256.toLowerCase()) {
                        console.warn(`[gilyon] checksum mismatch, left out: ${url}`);
                        return null;
                    }
                }
                return JSON.parse(new TextDecoder().decode(buf)) as T;
            } catch {
                return null;
            }
        })();
        cache.set(url, p);
    }
    return p;
}

const keyOf = (id: string) => id.replace(/\/+$/, '').split('/').pop() ?? id;

let cataloguePromise: Promise<Catalogue> | null = null;

export function loadCatalogue(): Promise<Catalogue> {
    cataloguePromise ??= (async () => {
        const index = await getJson<{
            languages?: Record<string, { path: string }>;
            publishers?: Array<{ path: string; status?: string }>;
        }>(GILYON_CATALOGUE);
        const twoLetter: Record<string, string> = {};
        for (const [two, l] of Object.entries(index?.languages ?? {})) {
            const three = /(?:^|\/)([a-z]{3})\.json$/.exec(l.path)?.[1];
            if (three) twoLetter[three] = two;
        }
        const slices = await Promise.all(
            (index?.publishers ?? [])
                .filter((p) => !p.status || p.status === 'listed')
                .map((p) => getJson<{ collections?: Array<Record<string, unknown>> }>(new URL(p.path, GILYON_CATALOGUE).href))
        );
        const seen = new Set<string>();
        const collections: CollectionInfo[] = [];
        for (const slice of slices) {
            for (const c of slice?.collections ?? []) {
                const id = String(c.id ?? '');
                if (!id || seen.has(id) || (c.status && c.status !== 'listed')) continue;
                seen.add(id);
                collections.push({
                    key: keyOf(id),
                    id,
                    manifest: String(c.manifest ?? `${id}/manifest.json`),
                    title: (c.title as Record<string, string>) ?? { en: keyOf(id) },
                    license: c.license as string | undefined,
                    attribution: c.attribution as string | undefined,
                    languages: (c.languages as string[]) ?? [],
                    books: (c.books as string[]) ?? []
                });
            }
        }
        return { collections, twoLetter };
    })();
    return cataloguePromise;
}

/** The collections read by an adapter (config [adapted]); `books` empty
 *  for one that covers every book. */
export function adaptedCollections(): CollectionInfo[] {
    return GILYON_ADAPTED.map((a) => ({
        key: a.key,
        id: a.key,
        manifest: 'manifest.json',
        title: a.title,
        license: a.license,
        attribution: a.attribution,
        languages: Object.keys(a.languages),
        books: a.books ?? [],
        adapted: a
    }));
}

/** An adapted collection's book (HelloAO, unfoldingWord: its chapter),
 *  converted, once per visit and language: read(path) gives its files. Null
 *  when the publisher has no notes on it. */
function adaptedBook(a: AdaptedConfig, book: string, chapters: number[], lang: string | null): Promise<((path: string) => unknown) | null> {
    const code = (lang && a.languages[lang]) || null;
    const url = `adapted:${a.key}/${book}/${a.adapter === 'helloao' || a.adapter === 'unfoldingword' ? `${chapters.join('+')}/` : ''}${code ?? ''}`;
    let p = cache.get(url) as Promise<((path: string) => unknown) | null> | undefined;
    if (!p) {
        p = (async () => {
            try {
                if (a.adapter === 'bcv') {
                    // (The adapter keeps the files books and datasets share;
                    // a book without speeches has no file and is empty.)
                    const { load } = await import('./vendor/bcv.mjs');
                    const c = await load({
                        dataset: a.resource,
                        book,
                        revisions: a.revisions ?? {}
                    });
                    return (path: string) => c.files.get(path) ?? null;
                }
                if (a.adapter === 'helloao') {
                    const { load } = await import('./vendor/helloao.mjs');
                    const c = await load({ source: a.resource, book, chapters, ...(a.top ? { top: a.top } : {}) });
                    return (path: string) => c.files.get(path) ?? null;
                }
                if (a.adapter === 'unfoldingword') {
                    // (The adapter keeps the book's notes for its other chapters.)
                    const { load } = await import('./vendor/unfoldingword.mjs');
                    const c = await load({ dataset: a.resource, book, chapters });
                    return (path: string) => c.files.get(path) ?? null;
                }
                const { load } = await import('./vendor/aquifer.mjs');
                const c = await load({ resource: a.resource, book, languages: code ? [code] : [] });
                return (path: string) => c.files.get(path) ?? null;
            } catch (e) {
                console.warn(`[gilyon] ${a.key} ${book}: not read`, e);
                // A dataset or chapter not reached is tried again next time.
                if (a.adapter !== 'aquifer') cache.delete(url);
                return null;
            }
        })();
        cache.set(url, p);
    }
    return p;
}

/** Does a manifest file hold annotations for this chapter? A book-level
 *  file ("JOS") counts for the book's first chapter. */
function coversChapter(f: ManifestFile, book: string, chapter: number): boolean {
    if (f.books && !f.books.includes(book)) return false;
    const r = f.ref ? parseRef(f.ref) : null;
    if (!r) return false;
    if (r.book !== book) return false;
    if (r.chapter == null) return chapter === 1;
    const end = r.endChapter ?? r.chapter;
    return r.chapter <= chapter && chapter <= end;
}

/**
 * The annotations for one chapter, by the visitor's choices. `iso` is the
 * reader's (three-letter) language.
 */
export async function loadChapterAnnotations(
    iso: string,
    book: string,
    chapter: number,
    prefs: GilyonPrefs,
    /** adapted: false leaves out the collections an adapter reads (they
     *  download a whole book): for showing the others first. */
    opts: {
        adapted?: boolean;
        /** The chapters the page draws on (anchor.ts numbersOnScreen), where
         *  the Bible divides the text its own way; anchorAnnotations then
         *  keeps what is on the page. */
        numbers?: ChapterNumbers;
    } = {}
): Promise<ChapterAnnotations> {
    const numbers = opts.numbers ?? { source: [chapter], english: [chapter] };
    const wanted = [...new Set([...numbers.source, ...numbers.english])];
    const { collections, twoLetter } = await loadCatalogue();
    // The Bible's language, two-letter: by the catalogue, else by an adapted
    // collection's languages (their publisher's codes are three-letter too).
    const lang =
        twoLetter[iso] ??
        GILYON_ADAPTED.flatMap((a) => Object.entries(a.languages)).find(([, code]) => code === iso)?.[0] ??
        null;
    // Close languages whose notes this Bible also gets (config).
    const near = GILYON_NEAR_LANGUAGES[iso] ?? [];
    const empty: ChapterAnnotations = { book, chapter, lang, available: [], shown: new Map(), items: [] };
    const listed = collections.filter((c) => c.books.includes(book));
    // An adapted collection covering the book, unless a catalogue collection
    // it yields to does.
    const adapted = adaptedCollections().filter(
        (c) =>
            (!c.adapted!.books || c.books.includes(book)) &&
            !(c.adapted!.yieldsTo && listed.some((l) => l.key === c.adapted!.yieldsTo))
    );
    const available = [...listed, ...adapted];
    if (!prefs.enabled || !available.length) return { ...empty, available };

    const chosen = available.filter(
        (c) =>
            (opts.adapted !== false || !c.adapted) &&
            // An adapted collection is a download of its own: not for kinds
            // that aren't shown.
            (!c.adapted?.kinds || c.adapted.kinds.some((k) => prefs.kinds[k])) &&
            prefs.collections[c.key] !== false &&
            (prefs.otherLanguages ||
                !c.languages.length ||
                (!!lang && c.languages.includes(lang)) ||
                c.languages.some((l) => near.includes(l)) ||
                c.languages.some((l) => prefs.alsoLanguages?.includes(l)))
    );

    const perCollection = await Promise.all(
        chosen.map(async (c) => {
            // An adapted collection: its book converted in memory, in the
            // reader's language (or a near one) where it has it.
            const inMemory = c.adapted
                ? await adaptedBook(
                      c.adapted,
                      book,
                      numbers.english,
                      (lang && c.languages.includes(lang) && lang) || near.find((l) => c.languages.includes(l)) || null
                  )
                : null;
            if (c.adapted && !inMemory) return null;
            const read = <T,>(path: string, sha?: string): Promise<T | null> =>
                inMemory ? Promise.resolve(inMemory(path) as T | null) : getJson<T>(base + path, sha);
            const base = c.manifest.replace(/[^/]*$/, '');
            const manifest = await read<Manifest>(c.adapted ? 'manifest.json' : c.manifest.slice(base.length));
            if (!manifest) return null;
            // The wording's language: the reader's, else the collection's own.
            const bodyLangs = Object.keys(manifest.languages ?? {});
            const bodyLang =
                (lang && bodyLangs.includes(lang) && lang) ||
                near.find((l) => bodyLangs.includes(l)) ||
                (manifest.sourceLanguage && bodyLangs.includes(manifest.sourceLanguage) && manifest.sourceLanguage) ||
                bodyLangs[0] ||
                null;
            const files = manifest.files.filter((f) => wanted.some((n) => coversChapter(f, book, n)));
            const items = forTranslators((
                await Promise.all(
                    files.map(async (f) => {
                        const body = bodyLang ? f.bodies?.[bodyLang] : undefined;
                        const [file, bodies] = await Promise.all([
                            read<RawAnnotationFile>(f.path, f.sha256),
                            body ? read<RawBodyFile>(body.path, body.sha256) : Promise.resolve(null)
                        ]);
                        return file ? toItems(c.key, file, bodies, bodyLang ?? lang) : [];
                    })
                )
            ).flat());
            // A wording that is a machine translation as a whole.
            const machine = !!bodyLang && manifest.languages?.[bodyLang]?.translation?.status === 'machine';
            return { c, items: machine ? items.map((i) => (i.html ? { ...i, machine: true } : i)) : items };
        })
    );

    const shown = new Map<string, CollectionInfo>();
    const items: GilyonItem[] = [];
    for (const r of perCollection) {
        if (!r) continue;
        const mine = r.items.filter((i) => prefs.kinds[i.kind] && hasContent(i));
        if (!mine.length) continue;
        shown.set(r.c.key, r.c);
        items.push(...mine);
    }
    // Speeches with their hearers, and names for both from the entities of
    // any collection loaded (also when people and places aren't shown).
    const all = perCollection.flatMap((r) => r?.items ?? []);
    return {
        book,
        chapter,
        lang,
        available,
        shown,
        items: joinSpeeches(items, wordNames(all)),
        mentions: explicitMentions(all)
    };
}
