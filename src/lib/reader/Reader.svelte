<script lang="ts">
    import { chapterStoryPath, loadChapterStoryIndex, type ChapterStoryIndex } from '../bw/chapter-stories';
    import { currentAllowedTemplates } from '../data/site-resolve';
    import { onMount, onDestroy, tick } from 'svelte';
    const browser = typeof window !== "undefined";
    import {
        useSwipe,
        usePinch,
        type SwipeCustomEvent,
        type PinchCustomEvent
    } from 'svelte-gestures';
    import { chapterCount, chapterNumbers, nearestChapter, type Catalog, type CatalogDoc } from './catalog';
    import { draftFor, draftNames, draftReviewUrl, fetchDraftChapter, fetchDraftNotes, isPublishedChapter, type DraftNote, type DraftStatus } from '../bw/drafts';
    import { loadReaderCatalog } from './readerCatalog';
    import { loadDocSet, isLoaded } from './store';
    import { renderChapterHtml, injectPlacementVideos, verseLabelIncludes, verseLabelStart, chapterVerses, type ChapterVerse, type RenderResult } from '../sofria';
    import { pkfRenderOptions } from '../sofria/pkf';
    import { captionModeFor } from '../data/figureCaptions';
    import { loadChapterDoc, getChapterSource } from '../bw/chapter-doc';
    import { resolveTextEditions } from '../bw/text-edition';
    import type { PkfAssets } from '../bw/pkf-info';
    import { ensureSabStyles, clearSabLangStyles } from '../sofria/styles';
    import { nameFor } from '../data/languageNames';
    import type { MediaManifest, VideoEntry, AudioEntry } from '../data/pkfInfo';
    import { settings } from './settings';
    import SettingsPanel from './SettingsPanel.svelte';
    import AudioPlayer from './AudioPlayer.svelte';
    import { $readerPlaying as readerPlaying, playReaderChapter } from './reader-audio';
    import {
        $audioKind as audioKind,
        $audioPosition as audioPosition,
        $isPlaying as isPlayingStore,
        pausePlayback,
    } from '../../stores/audio-store';
    import ReaderTopBar from './ReaderTopBar.svelte';
    import { getProskomma } from './store';
    import { glossaryFromJson, loadGlossary, lookup as lookupGlossary, type Glossary } from './glossary';
    import { saveLastPosition, loadLastPosition, hasLastPosition, resolvePosition, saveLastIso } from './position';
    import { $activePane as activePaneStore, rememberStoriesReturn } from '../../stores/branch-view-store';
    import { loadAppConfig, parseStartRef, type AppConfig } from '../data/app-config';
    import { resolveChapterAudioUrl, loadAudioChapterTiming, type ResolvedAudio } from '../bw/dbt-media';
    import { loadChapterTiming, verseAtTime, type TimingRow } from '../bw/pkf-timing';
    import { loadVernacularFontFace } from '../bw/vernacular-font';
    import { sungPreview, sungSources } from '../bw/sung';
    import { $sungChapters as sungChapters, loadSungChapters } from '../bw/sung-cdn';
    import type { ChapterTiming } from '../bw/audio-timing';
    import { $sungPlaying as sungPlaying, playSung } from './singing-audio';
    import SungChapter from './SungChapter.svelte';
    import { biblePath, isReaderPath, parseBiblePath } from './bible-url';
    import { t, localeCode } from '../bw/ui-locales';
    import { loadChapterAnnotations, type ChapterAnnotations } from '../gilyon/load';
    import { anchorAnnotations, numbersOnScreen, partsOnScreen } from '../gilyon/anchor';
    import { closeWordCard, markWords, openWordCard, stepWordCard, unmarkWords, type WordCardContext } from '../gilyon/wordcard';
    import type { ChapterParts } from './partAlignments';
    import { $wordCard as wordCardStore, $wordCardHere as wordCardHere } from '../../stores/word-card-store';
    import { gilyonPrefs, gilyonCollections } from '../gilyon/prefs';
    import { clearGilyon, decorateGilyon, handleGilyonClick, type GilyonContext } from '../gilyon/dom';
    import '../gilyon/gilyon.css';
    import { currentUiLang } from '../../stores/region-store';
    import { $parallelView as parallelViewStore } from '../../stores/parallel-view-store';
    import ParallelView from './ParallelView.svelte';
    import './reader.css';
    import '../sofria/sab-overlay.css';

    // UI language follows the active region (never the scripture ISO).
    const uiLang = currentUiLang();
    const tr = (k: string) => t(uiLang, 'reader.' + k);

    type Props = {
        iso: string;          // e.g. "zai"
    };
    let { iso }: Props = $props();

    // PKF asset bundle for this language (docSetId/pkfUrl/styleUrls/
    // figureUrls/media), when any canon resolves to a PKF edition —
    // resolved once on mount via the shared text-edition resolver. null
    // for PKF-less languages (helloAO-full or DBT-flat).
    let pkfExtras = $state<PkfAssets | null>(null);
    let media = $derived<MediaManifest | undefined>(pkfExtras?.media);

    let catalog = $state<Catalog | null>(null);
    let loadError = $state<string | null>(null);

    let currentBook = $state<CatalogDoc | null>(null);
    let currentChapter = $state<number>(1);
    let rendered = $state<RenderResult | null>(null);
    let rendering = $state(false);
    let renderError = $state<string | null>(null);
    let pkfLoaded = $state(false);
    let paneVisible = $state(true);
    // Set when the address named a chapter this language's Bible doesn't
    // have; cleared on the next chapter change.
    let urlRefMissing = $state<string | null>(null);
    // A draft text (config/drafts.toml): shown on grey under a warning,
    // with the chapter's own status.
    const draft = $derived(draftFor(iso));
    // An entry that joins a published text with the draft: only the draft's
    // chapters are grey; the published ones carry its credit instead.
    const chapterIsDraft = $derived(
        !!draft && !(currentBook && isPublishedChapter(draft, currentBook.bookCode, currentChapter))
    );
    let draftStatus = $state<DraftStatus | null>(null);
    let draftNotes = $state<DraftNote[]>([]);
    const DRAFT_NOTE_KINDS = ['T', 'E', 'H', 'N'];

    // Per-language config from the CDN contract: attribution, text direction,
    // and the default landing reference. Fetched once per language.
    let appCfg = $state<AppConfig | null>(null);
    let textDir = $state<'ltr' | 'rtl'>('ltr');
    // Settles once appCfg/textDir are known; chapters render after it, since
    // the renderer's options come from the app-config.
    let appCfgReady: Promise<unknown> = Promise.resolve();

    // Whole-chapter audio resolved from the /dbt CDN tree (media-index +
    // per-language filesets + timing), used when the CDN media manifest
    // (`media` prop, from info.json) has no audio for this book/chapter.
    // Tries every offered fileset, keyless sources first (raw CDN file >
    // helloao > DBT proxy) — see src/lib/bw/dbt-media.ts.
    let dbtAudio = $state<ResolvedAudio | null>(null);

    // The Bible reader is only available at Standard (2) and Study (3) levels.
    function bibleAllowed(): boolean {
        if (typeof localStorage === 'undefined') return false;
        const lvl = localStorage.getItem('bw-ui-level');
        return lvl === '2' || lvl === '3';
    }

    // The chapter the address names (/eng/b/gen/2), read now: by the time
    // the catalog has loaded, the effect below that keeps the address in step
    // with the pane has already rewritten it to /eng/ (no chapter is open
    // yet), and the chapter asked for would be lost.
    const initialUrlRef = browser ? parseBiblePath(window.location.pathname) : null;

    // Chapter -> picture story, for the topbar's story icon.
    let storyIndex = $state<ChapterStoryIndex | null>(null);
    if (browser) loadChapterStoryIndex().then((idx) => (storyIndex = idx));

    // Listeners on window, removed again when the reader is taken off the
    // page (page navigation no longer reloads the document).
    const windowListeners: [string, EventListener][] = [];
    let destroyed = false;
    function onWindow(name: string, fn: EventListener) {
        window.addEventListener(name, fn);
        windowListeners.push([name, fn]);
    }

    onMount(async () => {
        saveLastIso(iso);
        // Per-language app-config (attribution, text direction, default ref) —
        // PKF-only (loadAppConfig gates on hasPkf internally), so this never
        // resolves for flat-mode languages; their text direction instead
        // falls back to languageNames.ts's own 'rtl' flag below.
        const appCfgPromise = loadAppConfig(iso).then((cfg) => {
            if (!cfg) return cfg;
            appCfg = cfg;
            if (cfg.collection?.textDirection) textDir = cfg.collection.textDirection;
            return cfg;
        });
        appCfgReady = appCfgPromise;
        // Resolve which (if any) canon uses a PKF edition for this language —
        // drives styleUrls/figureUrls/media/docSetId/pkfUrl/ensurePkf/glossary.
        const [ntEditions, otEditions] = await Promise.all([
            resolveTextEditions(iso, 'nt'),
            resolveTextEditions(iso, 'ot')
        ]);
        const pkfEdition = [...ntEditions, ...otEditions].find((e) => e.provider === 'pkf' && e.pkf);
        pkfExtras = pkfEdition?.pkf ?? null;

        if (!pkfExtras && nameFor(iso)?.d === 'rtl') textDir = 'rtl';
        // The shared SAB scripture sheet, plus this language's delta.css
        // (fonts + colours) for PKF languages — replacing any other language's.
        ensureSabStyles(pkfExtras?.styleUrls ?? []);
        // Book names in the topbar and the Bible picker sit outside #container,
        // so delta.css's scoped font doesn't reach them: register the
        // language's @font-face under its own family and expose it as a
        // variable (reader.css, bible-picker.css).
        loadVernacularFontFace(iso).then((family) => {
            const root = document.documentElement.style;
            if (family) root.setProperty('--bible-vernacular-font', family);
            else root.removeProperty('--bible-vernacular-font');
        });
        document.addEventListener('click', onGlobalClick);
        document.addEventListener('keydown', onGlobalKey);
        try {
            catalog = await loadReaderCatalog(iso);
        } catch (e) {
            loadError = e instanceof Error ? e.message : String(e);
            return;
        }
        // Without per-chapter Sofria, chapters come from the whole PKF binary:
        // load it in the background so the first chapter open doesn't wait.
        if (pkfExtras && !pkfExtras.sofriaUrl) ensurePkf();

        // The page can be swapped away while the catalog loads.
        if (destroyed) return;

        // Initial visibility from the current pane.
        paneVisible = bibleAllowed() && activePaneStore.get().pane === 'bible';
        onWindow('pane-will-change', saveScroll);
        // Off to another page (not when it is swapped: the text is gone then).
        document.addEventListener('astro:before-preparation', saveScroll);
        onWindow('pane-changed', ((e: CustomEvent) => {
            const was = paneVisible;
            const now = bibleAllowed() && e.detail?.pane === 'bible';
            // Leaving the text for Stories: the chapter to come back to.
            if (was && !now && bibleAllowed() && e.detail?.pane === 'story' && currentBook)
                rememberStoriesReturn(biblePath(iso, { book: currentBook.bookCode, chapter: currentChapter }), `${bookLabel} ${chapterLabel}`);
            paneVisible = now;
            if (!was && now) tick().then(restoreScroll);
        }) as EventListener);
        // The browser's Back to a chapter's address (branch-view-store.ts).
        onWindow('return-to-chapter', ((e: CustomEvent) => {
            const { book, chapter } = e.detail;
            if (book === currentBook?.bookCode && chapter === currentChapter) return;
            const doc = catalog?.documents.find((d) => d.bookCode === book);
            if (doc) openBookChapter(doc, chapter);
        }) as EventListener);
        // If the user drops below Standard while viewing the Bible, hide it.
        onWindow('ui-level-changed', (() => {
            if (!bibleAllowed()) paneVisible = false;
        }) as EventListener);

        // Standard-mode bottom bar's Settings tab — opens this reader's
        // existing settings panel rather than a new one.
        onWindow('open-reader-settings', (() => {
            showSettings = true;
        }) as EventListener);

        // StandardBottomBar's Audio tab — this action moved out of the topbar
        // (see reader.css / StandardBottomBar), so it's triggered via a
        // window event instead of a direct prop now.
        onWindow('toggle-inline-audio', toggleInlineAudio);

        // The audio moved on to another chapter (the end of a file, or the
        // lock screen's next/previous): follow, if this reader was showing
        // the chapter it came from.
        onWindow('reader-audio-chapter', ((e: CustomEvent) => {
            const { iso: playingIso, book, chapter, from } = e.detail;
            if (playingIso !== iso || !from || !currentBook) return;
            if (from.book !== currentBook.bookCode || from.chapter !== currentChapter) return;
            if (book === from.book && chapter === from.chapter) return;
            const doc = catalog?.documents.find((d) => d.bookCode === book);
            if (doc) openBookChapter(doc, chapter);
        }) as EventListener);
        document.addEventListener('play', onMediaPlay, true);
        // Arriving while the reader's audio plays (back from another page,
        // or through the mini player): the bar is open.
        if ($readerPlaying) audioInline = true;

        // Sidebar navigation: open a specific book+chapter on demand
        onWindow('navigate-to-chapter', ((e: CustomEvent) => {
            const { book, chapter, highlightVerses } = e.detail;
            const doc = catalog?.documents.find((d) => d.bookCode === book);
            if (typeof window !== 'undefined' && window.location.search.includes('readerdebug')) {
                console.log('[readerdebug] navigate-to-chapter', { book, chapter, catalogLoaded: !!catalog, docFound: !!doc, currentBook: currentBook?.bookCode, currentChapter });
            }
            if (doc) {
                openBookChapter(doc, chapter).then(() => {
                    if (typeof window !== 'undefined' && window.location.search.includes('readerdebug')) {
                        console.log('[readerdebug] openBookChapter done', { currentBook: currentBook?.bookCode, currentChapter, hasRendered: !!rendered, renderError });
                    }
                    if (highlightVerses?.length) highlightVersesInDom(highlightVerses);
                });
            }
        }) as EventListener);

        // Auto-open straight to a chapter — no intermediate
        // "choose a book" landing click; matches sab-pwa, which never makes you
        // click through an extra screen just to see the picker exists. First-ever
        // visit (nothing saved yet) prefers the language's own start-at-reference
        // over the hardcoded Matthew-1 default.
        // A chapter address (/eng/b/gen/2) wins over everything else; a book or
        // chapter this Bible doesn't have falls through to the usual start.
        const urlRef = initialUrlRef;
        const urlDoc = urlRef?.iso === iso ? catalog?.documents.find((d) => d.bookCode === urlRef.book) : null;
        // A book this Bible has, at a chapter it hasn't (a draft's few),
        // opens at the nearest chapter it has.
        if (urlRef && urlDoc && chapterNumbers(urlDoc).length) {
            openBookChapter(urlDoc, urlRef.chapter);
        } else if (catalog) {
            let want = loadLastPosition();
            if (!hasLastPosition()) {
                const cfg = await appCfgPromise;
                want = parseStartRef(cfg?.features?.['start-at-reference']) ?? want;
            }
            const available = catalog.documents.map((d) => ({ bookCode: d.bookCode, chapters: chapterCount(d) }));
            const resolved = resolvePosition(want, available);
            const doc = resolved ? catalog.documents.find((d) => d.bookCode === resolved.book) : null;
            if (doc && resolved) await openBookChapter(doc, resolved.chapter);
        }
        if (urlRef?.iso === iso && !(urlDoc && chapterNumbers(urlDoc).includes(urlRef.chapter))) {
            urlRefMissing = `${urlRef.book} ${urlRef.chapter}`;
        }
    });

    // While the Bible pane shows, the address names its chapter
    // (/eng/b/gen/2); when another pane takes over it goes back to /eng/.
    // Only on the reader's own page, never on story or browse pages.
    $effect(() => {
        if (!browser || !isReaderPath(window.location.pathname, iso)) return;
        const want = paneVisible && currentBook
            ? biblePath(iso, { book: currentBook.bookCode, chapter: currentChapter })
            : `/${iso}/`;
        if (window.location.pathname !== want) {
            history.replaceState(history.state, '', want + window.location.search + window.location.hash);
        }
    });

    onDestroy(() => {
        if (!browser) return;
        destroyed = true;
        document.removeEventListener('astro:before-preparation', saveScroll);
        document.removeEventListener('play', onMediaPlay, true);
        document.body.classList.remove('reader-audio-bar');
        for (const [name, fn] of windowListeners) window.removeEventListener(name, fn);
        windowListeners.length = 0;
        clearSabLangStyles();
        document.removeEventListener('click', onGlobalClick);
        document.removeEventListener('keydown', onGlobalKey);
    });

    async function ensurePkf() {
        if (!pkfExtras) return;
        if (pkfLoaded || isLoaded(pkfExtras.docSetId)) {
            pkfLoaded = true;
            return;
        }
        await loadDocSet(pkfExtras.docSetId, pkfExtras.pkfUrl);
        pkfLoaded = true;
    }

    async function openBookChapter(book: CatalogDoc, ch: number) {
        // A book that hasn't this chapter (a draft's may start at 20) opens
        // at the next one it has.
        ch = nearestChapter(book, ch);
        // Remember where the user was in the chapter they're leaving.
        saveScroll();
        if (currentBook) urlRefMissing = null;
        currentBook = book;
        currentChapter = ch;
        rendered = null;
        renderError = null;
        popover = null;
        rendering = true;
        // Persist globally so switching languages resumes at the same reference.
        saveLastPosition({ book: book.bookCode, chapter: ch });
        window.dispatchEvent(new CustomEvent('bible-position-changed', { detail: { book: book.bookCode, chapter: ch } }));
        try {
            const [res] = await Promise.all([loadChapterDoc(iso, book.bookCode, ch), appCfgReady]);
            rendered = res ? renderChapter(res.doc, book.bookCode, ch) : null;
            if (!res) renderError = tr('chapterFailed');
            const draftChapter = !!draft && !isPublishedChapter(draft, book.bookCode, ch);
            draftStatus = draftChapter ? ((await fetchDraftChapter(draft!, book.bookCode, ch))?.status ?? null) : null;
            draftNotes = draftChapter ? await fetchDraftNotes(draft!, book.bookCode, ch) : [];
            chapterText = res
                ? { book: book.bookCode, chapter: ch, verses: chapterVerses(res.doc), hint: getChapterSource(iso, book.bookCode, ch)?.id ?? null }
                : null;
        } catch (e) {
            renderError = e instanceof Error ? e.message : String(e);
        } finally {
            rendering = false;
        }
        // After the new chapter is in the DOM, restore prior scroll for this
        // reference (or jump to top for first visit).
        await tick();
        if (currentBook === book && currentChapter === ch) restoreScroll();
    }

    /** Render a chapter doc through bibles' reference renderer (SAB DOM). PKF
     *  languages take their options from app-config (red letters, verse-1
     *  number, chapter number style, glossary words); other sources use the
     *  renderer's defaults, minus glossary links (they have no glossary). */
    function renderChapter(doc: Parameters<typeof renderChapterHtml>[0], bookCode: string, ch: number): RenderResult {
        const base = pkfRenderOptions(appCfg);
        const placed = media?.videos.filter(
            (v) => v.placement?.bookCode === bookCode && v.placement?.chapter === ch
        );
        const figureUrls = pkfExtras?.figureUrls ?? {};
        return renderChapterHtml(injectPlacementVideos(doc, placed), {
            ...base,
            ...(pkfExtras ? { keywordLinks: base.glossaryLinks !== false } : { glossaryLinks: false }),
            direction: textDir,
            figureUrl: (src) => figureUrls[src] ?? null,
            showImages: $settings.showIllustrations,
            showVideos: $settings.showVideos,
            captions: captionModeFor(iso),
            video: (id) => {
                const v = media?.videos.find((x) => x.id === id);
                return v ? { title: v.title, thumbnailUrl: v.thumbnailUrl } : null;
            }
        });
    }

    /** The rendered chapter's phrases (`div.seltxt[data-verse]`) covering any
     *  of `verses`. A verse spread over several paragraphs (poetry) has one
     *  phrase per paragraph; a range label ("2-3") counts for each verse. */
    function phrasesFor(verses: number[]): HTMLElement[] {
        const root = document.getElementById('content');
        if (!root || !verses.length) return [];
        return [...root.querySelectorAll<HTMLElement>('.seltxt[data-verse]')].filter((el) =>
            verses.some((n) => verseLabelIncludes(el.dataset.verse ?? '', n))
        );
    }

    function setPhraseClass(cls: string, els: HTMLElement[]) {
        document.querySelectorAll(`#content .${cls}`).forEach((el) => el.classList.remove(cls));
        els.forEach((el) => el.classList.add(cls));
    }

    function highlightVersesInDom(verses: number[]) {
        requestAnimationFrame(() => {
            const els = phrasesFor(verses);
            setPhraseClass('search-highlight', els);
            els[0]?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        });
    }

    let audioTimingRows = $state<TimingRow[] | null>(null);
    let lastHighlightedVerse: number | null = null;

    function highlightPlayingVerse(verseNum: number | null) {
        if (verseNum === lastHighlightedVerse) return;
        lastHighlightedVerse = verseNum;
        setPhraseClass('audio-playing', verseNum == null ? [] : phrasesFor([verseNum]));
    }

    // ---- audio: the app's one engine (stores/audio-store.ts) ----------

    /** The reader's audio is loaded, and it is the chapter on screen. */
    let playingHere = $derived(
        !!$readerPlaying &&
            $readerPlaying.iso === iso &&
            $readerPlaying.book === currentBook?.bookCode &&
            $readerPlaying.chapter === currentChapter
    );
    /** Who has the chapter sung: their player is below the text. */
    const sungAll = sungPreview();
    $effect(() => {
        void currentChapter; // (asks again if the list could not be had)
        loadSungChapters(iso);
    });
    let sungHere = $derived(
        $sungChapters && mode === 'text' && !$parallelViewStore && currentBook ? sungSources(iso, currentBook.bookCode, currentChapter, sungAll) : []
    );
    let sungEl = $state<HTMLElement>();
    function showSung() {
        sungEl?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        sungEl?.querySelector<HTMLElement>('button.play')?.focus({ preventScroll: true });
    }

    /** The song that is loaded, when it is the chapter on screen; and where
     *  its verses are, for the songs that have that. */
    let sungSong = $derived(
        $sungPlaying?.iso === iso && $sungPlaying.book === currentBook?.bookCode && $sungPlaying.chapter === currentChapter
            ? $sungPlaying
            : null
    );
    let sungVerses = $state.raw<ChapterTiming | null>(null);
    $effect(() => {
        const song = sungSong;
        sungVerses = null;
        if (!song) return;
        let cancelled = false;
        sungHere.find((s) => s.id === song.source)?.timing?.(song.iso, song.book, song.chapter)
            .then((verses) => { if (!cancelled) sungVerses = verses; });
        return () => { cancelled = true; };
    });

    /** Name of the chapter that is playing, when it is another one. */
    let playingLabel = $derived.by(() => {
        const p = $readerPlaying;
        if (!p) return '';
        const doc = catalog?.documents.find((d) => d.bookCode === p.book);
        return `${doc ? (doc.toc2 ?? doc.toc ?? doc.bookCode) : p.book} ${p.chapter}`;
    });

    // The verse being read aloud is marked, when the chapter on screen is
    // the one that is playing.
    $effect(() => {
        const t = $audioPosition.time;
        if (playingHere && rendered) handleAudioTimeUpdate(t);
        else if (sungVerses && rendered) highlightPlayingVerse(verseAt(sungVerses, t));
        else highlightPlayingVerse(null);
    });

    function verseAt(timing: ChapterTiming, t: number): number | null {
        const verse = Object.entries(timing).find(([, [start, end]]) => t >= start && t < end)?.[0];
        return verse == null ? null : parseInt(verse, 10);
    }

    /** Where a verse starts in the chapter's audio (seconds), or null when
     *  the chapter has no timing for it. */
    function verseStartTime(verse: number): number | null {
        if (audioTimingRows) {
            const row = audioTimingRows.find(([, , label]) => verseLabelStart(label) === verse);
            return row ? row[0] : null;
        }
        return dbtTimingVerses?.[String(verse)]?.[0] ?? null;
    }

    /** Play the chapter on screen, from `at` seconds. Called from a tap. */
    function playChapterAudio(at?: number) {
        const url = chapterAudio.find((a) => a.url)?.url;
        if (!url || !currentBook || !catalog) return;
        // One thing at a time: the reader's own videos stop.
        document.querySelectorAll<HTMLVideoElement>('#reader-root video').forEach((v) => v.pause());
        playReaderChapter({
            iso,
            books: catalog.documents.map((d) => ({
                bookCode: d.bookCode,
                name: d.toc2 ?? d.toc ?? d.bookCode,
                chapters: chapterCount(d),
            })),
            items: media?.audio.items ?? [],
            book: currentBook.bookCode,
            chapter: currentChapter,
            url,
            at,
        });
    }

    function showPlayingChapter() {
        const p = $readerPlaying;
        const doc = p ? catalog?.documents.find((d) => d.bookCode === p.book) : null;
        if (p && doc) openBookChapter(doc, p.chapter);
    }

    /** …and the other way round: a video of the reader starts, the audio
     *  pauses. (`play` does not bubble; this listens in the capture phase.) */
    function onMediaPlay(e: Event) {
        const el = e.target as HTMLElement | null;
        if (el?.tagName === 'VIDEO' && el.closest('#reader-root') && $isPlayingStore) pausePlayback();
    }

    // The floating mini player gives way to this bar while the bar shows the
    // reader's audio.
    $effect(() => {
        const barShows = paneVisible && mode === 'text' && audioInline && chapterAudio.length > 0;
        document.body.classList.toggle('reader-audio-bar', barShows && $audioKind === 'reader');
    });

    function handleAudioTimeUpdate(t: number) {
        if (audioTimingRows) {
            const label = verseAtTime(audioTimingRows, t);
            highlightPlayingVerse(label ? verseLabelStart(label) : null);
            return;
        }
        if (dbtTimingVerses) {
            highlightPlayingVerse(verseAt(dbtTimingVerses, t));
        }
    }

    /** Open the book/chapter picker, anchored under the triggering element
     * (SAB-style dropdown — see BiblePickerSheet.tsx), landing on the given
     * tab (sab-pwa has separate Book/Chapter trigger buttons in the header,
     * each opening straight to their own tab). */
    function openPicker(anchorRect?: DOMRect, initialTab: 'book' | 'chapter' = 'book') {
        window.dispatchEvent(
            new CustomEvent('open-bible-picker', { detail: { iso, anchorRect, initialTab } })
        );
    }

    // Two different left navigation panes, one per UI level: the hierarchical
    // AppSidebar (Study/level 3 only) and the flat sab-pwa-style
    // StandardSidebar (Standard/level 2 only). Same hamburger button in the
    // topbar, different event depending on which level is active.
    function openSidebar() {
        const lvl = typeof localStorage !== 'undefined' ? localStorage.getItem('bw-ui-level') : null;
        window.dispatchEvent(new CustomEvent(lvl === '2' ? 'toggle-standard-sidebar' : 'toggle-sidebar'));
    }

    let chapterList = $derived(
        currentBook ? chapterNumbers(currentBook) : []
    );

    /** Format-mode tabs (Tier 2): Text is the default; Video appears only
     *  when the current chapter has chapter-level video entries. Audio has
     *  no tab of its own — it's the ♪ toggle's bottom-pinned bar instead
     *  (matches sab-pwa's single mute/volume icon, not a full mode switch;
     *  a dedicated "Audio" tab that replaced the text was redundant with it). */
    type ReaderMode = 'text' | 'video';
    let mode = $state<ReaderMode>('text');
    function setMode(m: ReaderMode) {
        mode = m;
    }
    // Fall back to Text when the current chapter doesn't have video, or
    // when settings hide it.
    $effect(() => {
        if (mode === 'video' && (videosForChapter.length === 0 || !$settings.showVideos))
            mode = 'text';
    });
    function prevChapter() {
        const prev = chapterList[chapterList.indexOf(currentChapter) - 1];
        if (!currentBook || prev == null) return;
        openBookChapter(currentBook, prev);
    }
    function nextChapter() {
        const next = chapterList[chapterList.indexOf(currentChapter) + 1];
        if (!currentBook || next == null) return;
        openBookChapter(currentBook, next);
    }

    /* ---- swipe + pinch on the chapter body --------------------------------
     * Swipe left / right → next / prev chapter.
     * Pinch in / out     → bump font size by ±1.
     */
    function doSwipe(e: SwipeCustomEvent) {
        const dir = e.detail.direction;
        if (dir === 'left') nextChapter();
        else if (dir === 'right') prevChapter();
    }
    let lastPinch = 1;
    function doPinch(e: PinchCustomEvent) {
        const scale = e.detail.scale;
        if (Math.abs(scale - lastPinch) > 0.1) {
            adjustFontSize(scale > lastPinch ? 1 : -1);
            lastPinch = scale;
        }
    }

    /* ---- saved scroll position per book/chapter --------------------------- */
    // (In the tab's storage: a story is another page, and the way back from
    // it makes the reader anew.)
    const SCROLL_KEY = 'bw-reader-scroll';
    const SCROLL_KEPT = 100;
    const chapterKey = (b: string, ch: number) => `${iso}|${b}|${ch}`;
    function savedScrolls(): Array<[string, number]> {
        try {
            const v = JSON.parse(sessionStorage.getItem(SCROLL_KEY) ?? '[]');
            return Array.isArray(v) ? v : [];
        } catch {
            return [];
        }
    }
    function saveScroll() {
        // Not while another pane shows (its scroll), nor before there is text.
        if (!browser || !currentBook || !paneVisible || rendering || !rendered) return;
        const key = chapterKey(currentBook.bookCode, currentChapter);
        const kept = savedScrolls().filter(([k]) => k !== key);
        try {
            sessionStorage.setItem(SCROLL_KEY, JSON.stringify([...kept, [key, Math.round(window.scrollY)]].slice(-SCROLL_KEPT)));
        } catch {
            // no storage: chapters open at their start
        }
    }
    function restoreScroll() {
        if (!browser || !currentBook || !paneVisible || destroyed) return;
        const key = chapterKey(currentBook.bookCode, currentChapter);
        window.scrollTo(0, savedScrolls().find(([k]) => k === key)?.[1] ?? 0);
    }

    /** Footnote / xref / glossary popover. Rendered as a bottom-pinned stack
     *  card so it's always reachable on mobile and never obscures the verse
     *  the user just tapped (the SE/SAB pattern). */
    type Popover =
        | { kind: 'note'; id: string }
        | { kind: 'glossary'; term: string; definition: string };
    let popover = $state<Popover | null>(null);
    let popoverEl: HTMLDivElement | null = $state(null);
    let popoverNote = $derived(
        popover?.kind === 'note' ? rendered?.notes.find((n) => n.id === (popover as { id: string }).id) : undefined
    );

    async function openGlossaryPopover(term: string) {
        await loadGlossaryOnce();
        const entry = lookupGlossary(glossary, term);
        if (!entry) return; // silent if no glossary entry
        popover = { kind: 'glossary', term: entry.term, definition: entry.definition };
    }
    function closePopover() {
        popover = null;
    }

    /** Glossary map — lazy-loaded on first glossary-term click. */
    let glossary = $state<Glossary | null>(null);
    let glossaryLoad: Promise<void> | null = null;
    function loadGlossaryOnce(): Promise<void> {
        glossaryLoad ??= (async () => {
            const extras = pkfExtras;
            if (!extras) return;
            if (extras.glossaryUrl) {
                const response = await fetch(extras.glossaryUrl).catch(() => null);
                if (response?.ok) glossary = glossaryFromJson(await response.json());
                return;
            }
            // Older deployments: the glossary book inside the .pkf.
            await ensurePkf();
            glossary = loadGlossary(getProskomma(), extras.docSetId);
        })();
        return glossaryLoad;
    }

    /** Settings drawer visibility toggle. */
    let showSettings = $state(false);

    let displayHtml = $derived(rendered?.html ?? '');

    // ---- Gilyon annotations (src/lib/gilyon/) ---------------------------
    // The chapter's annotations, by the visitor's choices ($gilyonPrefs):
    // fetched when the chapter or the choices change, then placed in the
    // rendered text, again each time it is rendered.
    let gilyon = $state<ChapterAnnotations | null>(null);
    // The verse text of the chapter on screen (and its source edition), for
    // placing annotations on its words where an alignment of exactly this
    // text is published (src/lib/gilyon/anchor.ts).
    let chapterText = $state<{ book: string; chapter: number; verses: ChapterVerse[]; hint: string | null } | null>(null);
    $effect(() => {
        const book = currentBook?.bookCode;
        const chapter = currentChapter;
        const prefs = $gilyonPrefs;
        const text = chapterText;
        if (!browser || !book) return;
        let alive = true;
        // Twice: without the collections an adapter reads (a whole book of
        // notes to download), then with them, so the others need not wait.
        // The first never replaces the second.
        let complete = false;
        const ready = !!text && text.book === book && text.chapter === chapter;
        // Where this Bible divides the chapters its own way, the notes of
        // more than one chapter of the source (or of English Bibles).
        const numbers = ready && prefs.enabled ? numbersOnScreen(iso, book, chapter, text.verses, text.hint) : Promise.resolve(undefined);
        const show = (withAdapted: boolean) =>
            numbers
                .then((n) => loadChapterAnnotations(draft?.language ?? iso, book, chapter, prefs, { adapted: withAdapted, numbers: n }))
                .then(async (data) => {
                    if (!alive || (!withAdapted && complete)) return;
                    if (withAdapted) complete = true;
                    // At the verses first, then on the words when they can be.
                    const n = await numbers;
                    const plain = !n || (n.source.length === 1 && n.english.length === 1);
                    gilyon = plain ? data : { ...data, items: [] };
                    gilyonCollections.set(data.available);
                    if (!data.items.length || !ready) return;
                    const placed = await anchorAnnotations(data, iso, text.verses, text.hint);
                    if (alive && placed !== data && (withAdapted || !complete)) gilyon = placed;
                })
                .catch(() => {});
        show(false);
        show(true);
        return () => {
            alive = false;
        };
    });

    const gilyonContext: GilyonContext = {
        lang: localeCode(uiLang),
        labels: {
            chapterNotes: tr('gilyonChapterNotes'),
            verseNotes: tr('gilyonVerseNotes'),
            sources: tr('gilyonSources'),
            speaker: tr('gilyonSpeaker'),
            names: tr('gilyonNames'),
            machine: tr('gilyonMachine'),
            speakers: tr('gilyonSpeakers'),
            someone: tr('gilyonSomeone')
        },
        bookName: (code) => {
            const doc = catalog?.documents.find((d) => d.bookCode === code);
            return doc ? (doc.toc2 ?? doc.toc ?? doc.bookCode) : null;
        },
        openRef: (book, chapter, verses) => {
            const doc = catalog?.documents.find((d) => d.bookCode === book);
            if (!doc || chapter > chapterCount(doc)) return;
            openBookChapter(doc, chapter).then(() => {
                if (verses.length) highlightVersesInDom(verses);
            });
        },
        verseText: (verse) => {
            const text = chapterText;
            if (!text) return null;
            const parts = text.verses.filter((v) => v.label === String(verse)).map((v) => v.text);
            return parts.length ? parts.join(' ') : null;
        },
        verseIncludes: verseLabelIncludes
    };

    $effect(() => {
        void displayHtml;
        const data = gilyon;
        const showing = mode === 'text' && !$parallelViewStore && !rendering;
        const book = currentBook?.bookCode;
        const chapter = currentChapter;
        tick().then(() => {
            const root = document.getElementById('content');
            if (!root) return;
            closeWordCard(root);
            if (showing && data && data.book === book && data.chapter === chapter) decorateGilyon(root, data, gilyonContext);
            else clearGilyon(root);
        });
    });

    // ---- The word card (src/lib/gilyon/wordcard.ts) ----------------------
    // Only while it is turned on: the word alignment of the text on screen.
    let wordParts = $state.raw<{ book: string; chapter: number; parts: ChapterParts } | null>(null);
    $effect(() => {
        const text = chapterText;
        const on = $wordCardStore;
        wordParts = null;
        wordCardHere.set(null);
        const root = document.getElementById('content');
        if (!on && root) closeWordCard(root);
        if (!on || !text) return;
        let alive = true;
        partsOnScreen(iso, text.book, text.chapter, text.verses, text.hint)
            .catch(() => null)
            .then((parts) => {
                if (!alive) return;
                wordParts = parts && { book: text.book, chapter: text.chapter, parts };
                wordCardHere.set(!!parts);
            });
        return () => {
            alive = false;
        };
    });

    /** What the cards need of the chapter on screen; null while they are
     *  off or it has no word alignment. */
    function wordContext(root: ParentNode): WordCardContext | null {
        const w = wordParts;
        if (!$wordCardStore || !w || w.book !== currentBook?.bookCode || w.chapter !== currentChapter) return null;
        return {
            parts: w.parts,
            book: w.book,
            iso: draft?.language ?? iso,
            labels: {
                meanings: tr('wordCardMeanings'),
                renderings: tr('wordCardRenderings'),
                none: tr('wordCardNone'),
                failed: tr('wordCardFailed'),
                loading: tr('wordCardLoading'),
                close: tr('close'),
                prev: tr('wordCardPrev'),
                next: tr('wordCardNext')
            },
            verseText: (v) => gilyonContext.verseText?.(v) ?? null,
            phrasesOf: (v) => [...root.querySelectorAll<HTMLElement>(`.seltxt[data-verse="${v}"]`)]
        };
    }

    /** A tap on the text with the word card on; true when it was a word's. */
    function tapWord(phrase: HTMLElement, root: HTMLElement, e: MouseEvent): boolean {
        const ctx = wordContext(root);
        return !!ctx && openWordCard(root, phrase, e.clientX, e.clientY, ctx, e.target as Element | null);
    }

    // The words that have a card are shown, each time the page's text is
    // drawn anew (its notes included).
    $effect(() => {
        void displayHtml;
        void gilyon;
        void wordParts;
        const showing = mode === 'text' && !$parallelViewStore && !rendering;
        tick().then(() => {
            const root = document.getElementById('content');
            if (!root) return;
            const ctx = showing ? wordContext(root) : null;
            if (ctx) markWords(root, ctx);
            else unmarkWords(root);
        });
    });

    // Still used by the pinch-to-zoom gesture (doPinch, below) even though
    // the topbar's own A-/A+ buttons were removed — pinch-zoom isn't one of
    // the topbar icons, and the Settings panel's font-size slider doesn't
    // cover gesture-driven adjustment.
    const FONT_SIZE_MIN = 14;
    const FONT_SIZE_MAX = 36;
    function adjustFontSize(delta: number) {
        settings.update((s) => ({
            ...s,
            fontSize: Math.max(FONT_SIZE_MIN, Math.min(FONT_SIZE_MAX, s.fontSize + delta))
        }));
    }

    // ---- audio toggle --------------------------------------------------
    // Toggles an inline audio bar within the Text view (matches SE: the
    // icon does not leave the text — it overlays an audio player above the
    // scripture). Independent from the Audio format tab, which still gives
    // a dedicated audio-only view. Trigger moved out of the topbar to
    // StandardBottomBar's own Audio tab — listens for a window event
    // instead of a direct prop, and broadcasts its own state back so the
    // bottom bar can show enabled/active correctly.
    let audioInline = $state(false);
    function toggleInlineAudio() {
        if (chapterAudio.length === 0) return;
        audioInline = !audioInline;
    }
    $effect(() => {
        window.dispatchEvent(new CustomEvent('audio-bar-state-changed', {
            detail: { hasAudio: chapterAudio.length > 0, inline: audioInline }
        }));
    });

    // ---- top-bar title -----------------------------------------------------
    // Split into separate Book/Chapter labels — the topbar shows them as two
    // independent dropdown triggers (sab-pwa's BookSelector/ChapterSelector),
    // not one combined title button.
    let bookLabel = $derived(
        currentBook ? (currentBook.toc2 ?? currentBook.toc ?? currentBook.bookCode) : iso
    );
    let chapterLabel = $derived(String(currentChapter));
    function onGlobalClick(e: MouseEvent) {
        if (!popover) return;
        const target = e.target as Node | null;
        if (popoverEl && target && popoverEl.contains(target)) return;
        // Ignore clicks on callers — their own handler manages the popover state.
        if (target instanceof HTMLElement && target.closest('#content a.footnote-caller, #content a.glossary')) return;
        closePopover();
    }
    function onGlobalKey(e: KeyboardEvent) {
        if (e.key === 'Escape' && popover) closePopover();
    }

    /** Audio entries from the CDN media manifest for the current book+chapter. */
    let audioForChapter = $derived<AudioEntry[]>(
        currentBook && media
            ? media.audio.items.filter(
                  (a) =>
                      a.url != null &&
                      a.bookCode === currentBook!.bookCode &&
                      a.chapter === currentChapter
              )
            : []
    );

    // Verse-synced audio highlighting (PKF timing/<BOOK>-<chapter>.json,
    // spec §9) — only ever published for chapters that have the local
    // SE-native audio (audioForChapter), so gate on that instead of firing
    // blind: a language with no audio at all (audioForChapter always empty)
    // would otherwise 404 a timing request on every single chapter view.
    // Even gated, an audio-having chapter can still lack timing specifically
    // (delivered per-chapter, not guaranteed) — a 404 there is expected per
    // spec, not a bug; loadChapterTiming() already no-ops on it silently.
    $effect(() => {
        const book = currentBook?.bookCode;
        const ch = currentChapter;
        audioTimingRows = null;
        lastHighlightedVerse = null;
        if (!book || audioForChapter.length === 0) return;
        let cancelled = false;
        loadChapterTiming(iso, book, ch).then((rows) => { if (!cancelled) audioTimingRows = rows; });
        return () => { cancelled = true; };
    });

    // When the CDN media manifest has no audio for this chapter, resolve the
    // /dbt CDN tree instead (covers both NT and OT, whichever filesets that
    // language actually offers — not limited to a single hand-picked fileset).
    $effect(() => {
        const book = currentBook?.bookCode;
        const ch = currentChapter;
        dbtAudio = null;
        if (!book || audioForChapter.length > 0) return;
        let cancelled = false;
        resolveChapterAudioUrl(iso, book, ch).then((r) => { if (!cancelled) dbtAudio = r; });
        return () => { cancelled = true; };
    });

    // Verse-sync highlighting for DBT-sourced audio — a separate timing
    // system from the PKF-native one above (§9): one chapter's
    // {[verse]: [start, end]} from loadAudioChapterTiming (PKF's, then
    // audio-sync's, then DBT's timestamps). Only attempted for sources
    // "dbt" and "pkf" (raw/contrib fileset ids follow a non-DBT scheme).
    //
    // Source "helloao" (see dbt-media.ts's module doc comment — currently
    // just BSB/hays) carries its own real per-verse start times directly
    // on the ResolvedAudio itself (verseStarts), fetched alongside the
    // audio URL in the same call — no separate lookup needed, unlike DBT's
    // loadAudioChapterTiming. Converted to the same {[verse]: [start, end]} shape
    // here: verse N's end = verse N+1's start; the last verse has no known
    // end (helloAO doesn't publish one), so it gets the same "+30s, no
    // real end known" fallback convention used elsewhere in this app for
    // exactly this situation (e.g. StoryReaderIsland's zero-duration fix).
    let dbtTimingVerses = $state<Record<string, [number, number]> | null>(null);
    $effect(() => {
        const book = currentBook?.bookCode;
        const ch = currentChapter;
        const audio = dbtAudio;
        dbtTimingVerses = null;
        if (!book || !audio) return;

        if (audio.source === 'helloao') {
            const starts = audio.verseStarts;
            if (!starts?.length) return;
            const verses: Record<string, [number, number]> = {};
            for (let i = 0; i < starts.length; i++) {
                const start = starts[i];
                const end = i + 1 < starts.length ? starts[i + 1] : start + 30;
                verses[String(i + 1)] = [start, end];
            }
            dbtTimingVerses = verses;
            return;
        }

        if ((audio.source !== 'dbt' && audio.source !== 'pkf') || !audio.editionId) return;
        let cancelled = false;
        loadAudioChapterTiming(iso, audio.editionId, audio.filesetId, book, ch).then((timing) => {
            if (cancelled) return;
            dbtTimingVerses = timing;
        });
        return () => { cancelled = true; };
    });

    /** Audio to actually play — CDN media if present, else the /dbt stream. */
    let chapterAudio = $derived<AudioEntry[]>(
        audioForChapter.length > 0
            ? audioForChapter
            : dbtAudio && currentBook
              ? [{
                    filename: `${currentBook.bookCode}-${currentChapter}`,
                    url: dbtAudio.url,
                    bookCode: currentBook.bookCode,
                    chapter: currentChapter,
                    num: null, len: null, size: null, timingFile: null, src: dbtAudio.source,
                }]
              : []
    );
    /** Videos attached to the current book+chapter. Split by whether they
     * have a verse-level placement: ones with a verse become the renderer's
     * `div.video-block`s between paragraphs (injectPlacementVideos), the rest
     * go in the top strip above the chapter body. */
    let videosForChapter = $derived<VideoEntry[]>(
        currentBook && media
            ? media.videos.filter(
                  (v) =>
                      v.placement?.bookCode === currentBook!.bookCode &&
                      v.placement?.chapter === currentChapter
              )
            : []
    );
    let topVideos = $derived<VideoEntry[]>(
        videosForChapter.filter((v) => v.placement?.verse == null)
    );

    /** Which top-strip video thumbnail has been clicked open; keyed by video.id.
     * In-text video blocks (inside {@html}) are handled via imperative DOM
     * replacement on click so the player survives re-renders of neighbouring state. */
    let openedVideos = $state<Set<string>>(new Set());
    function openVideo(v: VideoEntry) {
        openedVideos = new Set([...openedVideos, v.id]);
    }

    /** Attach an HLS .m3u8 stream to a <video> element. Safari plays HLS
     *  natively; everywhere else dynamically imports hls.js on first use so
     *  it stays out of the initial bundle. */
    async function attachHls(videoEl: HTMLVideoElement, url: string) {
        if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
            videoEl.src = url;
            videoEl.play().catch(() => {});
            return;
        }
        try {
            const mod = await import('hls.js');
            const Hls = (mod as { default: typeof import('hls.js').default }).default;
            if (Hls.isSupported()) {
                const hls = new Hls();
                hls.loadSource(url);
                hls.attachMedia(videoEl);
                hls.on(Hls.Events.MANIFEST_PARSED, () => videoEl.play().catch(() => {}));
                (videoEl as HTMLVideoElement & { _hls?: unknown })._hls = hls;
            } else {
                videoEl.src = url;
            }
        } catch {
            videoEl.src = url;
        }
    }

    /** Build a DOM player element for a video entry. Used both for reactive
     *  top-strip rendering and for imperative in-text replacement. */
    function buildPlayerElement(v: VideoEntry): HTMLElement {
        const wrap = document.createElement('div');
        wrap.className = 'reader-video-player reader-inline-video-player';
        if (v.kind === 'hls') {
            const video = document.createElement('video');
            video.controls = true;
            video.autoplay = true;
            video.setAttribute('playsinline', '');
            wrap.appendChild(video);
            attachHls(video, v.onlineUrl);
        } else if (v.kind === 'file') {
            const video = document.createElement('video');
            video.controls = true;
            video.autoplay = true;
            video.src = v.onlineUrl;
            wrap.appendChild(video);
        } else {
            const iframe = document.createElement('iframe');
            iframe.src = v.onlineUrl;
            iframe.title = v.title || 'video';
            iframe.width = String(v.width ?? 640);
            iframe.height = String(v.height ?? 360);
            iframe.frameBorder = '0';
            iframe.allow = 'autoplay; encrypted-media; picture-in-picture';
            iframe.setAttribute('allowfullscreen', '');
            wrap.appendChild(iframe);
        }
        if (v.title) {
            const title = document.createElement('div');
            title.className = 'reader-video-title';
            title.textContent = v.title;
            wrap.appendChild(title);
        }
        return wrap;
    }

    /** Svelte action that mounts a video player element (iframe for YouTube
     *  /ArcLight/etc., <video> for HLS and direct files) inside the node it's
     *  applied to. Used by the top-strip reactive rendering path. */
    function mountPlayer(node: HTMLElement, v: VideoEntry) {
        const player = buildPlayerElement(v);
        node.appendChild(player);
        return {
            destroy() {
                const hls = (player.querySelector('video') as (HTMLVideoElement & { _hls?: { destroy: () => void } }) | null)?._hls;
                if (hls) hls.destroy();
                node.replaceChildren();
            }
        };
    }

    /** Click / keydown delegation for the rendered scripture body (SAB DOM
     *  from render.js). Handles:
     *   - video blocks        → replace in place with a real player
     *   - footnote/xref callers (a.footnote-caller) → open popover
     *   - glossary words (a.glossary[match])        → open popover
     *   - phrase taps (.seltxt[data-verse])         → play the audio from that verse
     */
    function handleBodyClick(e: MouseEvent | KeyboardEvent) {
        const target = e.target as HTMLElement | null;
        if (!target) return;
        const isKey = e.type === 'keydown';
        if (
            isKey &&
            (e as KeyboardEvent).key !== 'Enter' &&
            (e as KeyboardEvent).key !== ' '
        )
            return;

        // Gilyon markers, panels and their references (a button's Enter
        // arrives as a click as well, so keys are left to that).
        const contentRoot = document.getElementById('content');
        if (contentRoot && target.closest('.gil-card-close')) {
            closeWordCard(contentRoot);
            return;
        }
        const step = contentRoot && target.closest('.gil-card-step');
        if (contentRoot && step) {
            const ctx = wordContext(contentRoot);
            const dir = step.classList.contains('gil-card-next') ? 1 : -1;
            if (ctx) stepWordCard(contentRoot, dir, ctx);
            contentRoot.querySelector<HTMLElement>(dir > 0 ? '.gil-card-next' : '.gil-card-prev')?.focus({ preventScroll: true });
            return;
        }
        if (isKey ? target.closest('.gil-mark, .gil-panel, .gil-chapter, .gil-sources, .gil-inline') : contentRoot && handleGilyonClick(target, contentRoot, e))
            return;

        const videoBlock = target.closest<HTMLElement>('.video-block[data-video-id]');
        if (videoBlock) {
            e.preventDefault();
            const v = media?.videos.find((x) => x.id === videoBlock.dataset.videoId);
            if (v) videoBlock.replaceWith(buildPlayerElement(v));
            return;
        }

        const caller = target.closest<HTMLElement>('a.footnote-caller[data-note]');
        if (caller) {
            e.preventDefault();
            popover = { kind: 'note', id: caller.dataset.note ?? '' };
            return;
        }

        // Glossary word (\w, and \k for PKF) — lazy-build the glossary map on first use.
        const term = target.closest<HTMLElement>('a.glossary[match]');
        if (term) {
            e.preventDefault();
            const match = term.getAttribute('match') ?? '';
            if (match) openGlossaryPopover(match);
            return;
        }

        // Phrase tap → the chapter's audio plays from that verse (when the
        // chapter has audio and timing for the verse), and the audio bar
        // opens. Not while text is being selected.
        const phrase = target.closest<HTMLElement>('.seltxt[data-verse]');
        if (phrase) {
            if (!isKey && window.getSelection()?.toString()) return;
            if (!isKey && contentRoot && tapWord(phrase, contentRoot, e as MouseEvent)) return;
            const verse = verseLabelStart(phrase.dataset.verse ?? '');
            // While the chapter's song is on, a verse is sung instead.
            if (sungSong && sungVerses) {
                const start = sungVerses[String(verse)]?.[0];
                if (start != null) playSung(sungSong, `${bookLabel} ${chapterLabel}`, start);
                return;
            }
            const at = verseStartTime(verse);
            if (at == null || chapterAudio.length === 0) return;
            audioInline = true;
            playChapterAudio(at);
        }
    }
</script>

<div style:display={paneVisible ? '' : 'none'}>
{#if loadError}
    <div class="alert alert-error text-sm">{tr('catalogFailed')}: {loadError}</div>
{:else if !catalog}
    <div class="text-sm text-base-content/60">{tr('loadingCatalog')}</div>
{:else if !currentBook}
    <!-- Transient: onMount auto-opens a chapter (last position, or the
         language's start-at-reference on a first-ever visit) the instant the
         catalog resolves — no "choose a book" click gate, matching sab-pwa. -->
    <div class="text-sm text-base-content/60">{tr('loadingChapter')}</div>
{:else}
    <section>
        <ReaderTopBar
            {bookLabel}
            {chapterLabel}
            onBookTap={(r) => openPicker(r, 'book')}
            onChapterTap={(r) => openPicker(r, 'chapter')}
            onMenu={openSidebar}
            parallelViewActive={$parallelViewStore}
            onSung={sungHere.length ? showSung : null}
            storyUrl={storyIndex && currentBook ? chapterStoryPath(storyIndex, iso, currentBook.bookCode, currentChapter, currentAllowedTemplates()) : null}
        />

        <!-- Floating side arrows: vertically centred on the viewport, hidden on
             narrow screens (mobile uses swipe). Mirror SAB's reading layout. -->
        <button
            type="button"
            class="reader-side-nav left"
            class:visible={chapterList.indexOf(currentChapter) > 0}
            onclick={prevChapter}
            aria-label={tr('prevChapter')}
        >
            ‹
        </button>
        <button
            type="button"
            class="reader-side-nav right"
            class:visible={chapterList.indexOf(currentChapter) < chapterList.length - 1}
            onclick={nextChapter}
            aria-label={tr('nextChapter')}
        >
            ›
        </button>

        {#if urlRefMissing}
            <div class="alert alert-warning text-sm reader-url-missing" role="status">
                {tr('chapterNotFound')}: {urlRefMissing}
            </div>
        {/if}

        {#if showSettings}
            <SettingsPanel onclose={() => (showSettings = false)} />
        {/if}

        {#if $settings.showVideos && videosForChapter.length > 0}
            <div class="reader-format-tabs">
                <button
                    type="button"
                    class:active={mode === 'text'}
                    onclick={() => setMode('text')}
                >
                    {tr('tabText')}
                </button>
                <button
                    type="button"
                    class:active={mode === 'video'}
                    onclick={() => setMode('video')}
                >
                    {tr('tabVideo')}
                </button>
            </div>
        {/if}

        <!-- id="container" + data-iso scope the CDN styles/delta.css (fonts + colour
             variables). delta.css keys its palette on data-color-theme; only the
             Normal one is used. -->
        {#if draft && !chapterIsDraft && draft.published}
            <p class="reader-published-note" lang={draft.bcp47}>{draft.published.credit} · {draft.published.licence}</p>
        {:else if draft}
            <div class="reader-draft-warning" role="note" lang={uiLang}>
                <strong>{tr('draftTitle')}</strong>
                <span>{tr('draftWarning')}</span>
                {#if draftStatus?.partial}
                    <span>{tr('draftPartial')}: {draftStatus.partial}</span>
                {/if}
                {#if draftStatus?.fields.length}
                    <details lang={draft.bcp47}>
                        <summary>{draftNames(draft).v}</summary>
                        <dl>
                            {#each draftStatus.fields as f}
                                <dt>{f.label}</dt>
                                <dd>{f.value}</dd>
                            {/each}
                        </dl>
                        {#if currentBook && draftReviewUrl(draft, currentBook.bookCode, currentChapter)}
                            <a
                                class="reader-draft-review"
                                lang={uiLang}
                                href={draftReviewUrl(draft, currentBook.bookCode, currentChapter)}
                                target="_blank"
                                rel="noopener noreferrer"
                            >
                                {tr('draftReview')} ↗
                            </a>
                        {/if}
                    </details>
                {/if}
            </div>
        {/if}

        <div
            id="container"
            class="reader-root"
            class:reader-draft={chapterIsDraft}
            data-iso={iso}
            data-color-theme="Normal"
            dir={textDir}
            style={`font-size:${$settings.fontSize}px;line-height:${$settings.lineHeight}`}
        >
            {#if mode === 'video' && videosForChapter.length > 0 && $settings.showVideos}
                <div class="reader-media">
                    <div class="reader-videos">
                        {#each videosForChapter as v (v.id)}
                            {#if openedVideos.has(v.id)}
                                <div
                                    class="reader-video-player"
                                    use:mountPlayer={v}
                                ></div>
                            {:else}
                                <button
                                    class="reader-video-thumb"
                                    type="button"
                                    onclick={() => openVideo(v)}
                                    aria-label={`${tr('play')} ${v.title}`}
                                    style={v.thumbnailUrl
                                        ? `background-image:url(${v.thumbnailUrl})`
                                        : ''}
                                >
                                    <span class="reader-video-play" aria-hidden="true">▶</span>
                                    <span class="reader-video-kind">{v.kind}</span>
                                    <span class="reader-video-title">{v.title}</span>
                                </button>
                            {/if}
                        {/each}
                    </div>
                </div>
            {/if}

            {#if mode === 'text' && $parallelViewStore && currentBook}
                <div class="reader-body reader-body-parallel">
                    <ParallelView
                        bookCode={currentBook.bookCode}
                        chapter={currentChapter}
                        {iso}
                    />
                </div>
            {:else if mode === 'text'}
                <!-- svelte-ignore a11y_click_events_have_key_events -->
                <!-- svelte-ignore a11y_no_static_element_interactions -->
                <div
                    id="content"
                    class="reader-body"
                    class:has-bottom-bar={audioInline && chapterAudio.length > 0}
                    onclick={handleBodyClick}
                    onkeydown={handleBodyClick}
                    {...useSwipe(doSwipe, () => ({
                        timeframe: 300,
                        minSwipeDistance: 60,
                        touchAction: 'pan-y'
                    }))}
                    {...usePinch(doPinch, () => ({ touchAction: 'pan-y' }))}
                >
                    {#if rendering}
                        <div class="text-sm text-base-content/60">{tr('loadingChapter')}</div>
                    {:else if renderError}
                        <div class="alert alert-error text-sm">
                            {renderError}
                            <button type="button" class="btn btn-sm" onclick={() => currentBook && openBookChapter(currentBook, currentChapter)}>
                                {tr('chapterRetry')}
                            </button>
                        </div>
                    {:else if rendered}
                        {#if rendered.introduction}
                            <details class="reader-intro">
                                <summary>{tr('introduction')}</summary>
                                {@html rendered.introduction}
                            </details>
                        {/if}
                        {@html displayHtml}
                    {:else}
                        <div class="text-sm text-base-content/60">{tr('noContent')}</div>
                    {/if}
                </div>
                {#if draft && draftNotes.length && !rendering}
                    <!-- A draft's own notes on the chapter (its .notes file), at
                         its end, their Markdown kept. -->
                    <section class="reader-draft-notes" lang={draft.bcp47}>
                        <h3 lang={uiLang}>{tr('draftNotes')}</h3>
                        <ol>
                            {#each draftNotes as n}
                                <li>
                                    <span class="reader-draft-note-at">{n.verse}</span>
                                    {#if DRAFT_NOTE_KINDS.includes(n.kind)}
                                        <span class="reader-draft-note-kind" lang={uiLang}>{tr('draftNote' + n.kind)}</span>
                                    {/if}
                                    <div class="reader-draft-note-body">{@html n.html}</div>
                                </li>
                            {/each}
                        </ol>
                    </section>
                {/if}
            {/if}
        </div>

        {#if sungHere.length && currentBook && rendered && !rendering}
            <div bind:this={sungEl}>
                <SungChapter sources={sungHere} {iso} book={currentBook.bookCode} chapter={currentChapter} title={`${bookLabel} ${chapterLabel}`} />
            </div>
        {/if}

        <!-- Bottom-pinned inline audio bar (toggle via ♪ in the topbar). -->
        {#if mode === 'text' && audioInline && chapterAudio.length > 0}
            <div class="reader-audio-bottom">
                <AudioPlayer
                    label={`${bookLabel} ${chapterLabel}`}
                    active={!!$readerPlaying}
                    current={playingHere}
                    {playingLabel}
                    onPlay={() => playChapterAudio()}
                    onShowPlaying={showPlayingChapter}
                />
            </div>
        {/if}

        {#if popover}
            <div
                class="reader-note-popover"
                class:above-audio={audioInline && chapterAudio.length > 0}
                bind:this={popoverEl}
                role="dialog"
                aria-label={popover.kind === 'glossary'
                    ? tr('glossary')
                    : popoverNote?.kind === 'xref'
                      ? tr('crossRef')
                      : tr('footnote')}
            >
                <button class="close" type="button" aria-label={tr('close')} onclick={closePopover}>
                    ×
                </button>
                {#if popover.kind === 'glossary'}
                    <div class="popover-term">{popover.term}</div>
                    <div class="note-body">{popover.definition}</div>
                {:else if popoverNote}
                    <div class="note-body">{@html popoverNote.html}</div>
                {/if}
            </div>
        {/if}
    </section>
{/if}

{#if appCfg?.copyright}
    <footer class="reader-copyright">
        <span class="reader-copyright-license">{appCfg.copyright.license}</span>
        {#if appCfg.copyright.holder}
            <span class="reader-copyright-holder"> · {appCfg.copyright.holder}</span>
        {/if}
    </footer>
{/if}
</div>
