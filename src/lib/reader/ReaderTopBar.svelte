<script lang="ts">
    /**
     * Look-alike of SE's top action bar, trimmed to just navigation: a
     * left-drawer hamburger, then separate Book / Chapter dropdown triggers
     * (sab-pwa's Navbar + BookSelector/ChapterSelector pattern — each opens
     * BiblePickerSheet landed on its own tab).
     *
     * Every icon this bar used to carry (search, in-chapter find, share,
     * audio, font size, bookmark, settings) has moved: the ones reachable
     * elsewhere (AI search, font size, settings) were removed outright since
     * they duplicated StandardBottomBar/StandardSidebar/SettingsPanel;
     * in-chapter find was dropped (AI search already covers it); share and
     * bookmark moved to the left-nav sidebars; audio moved to
     * StandardBottomBar's own tab. See Reader.svelte's `toggle-bookmark` /
     * `toggle-inline-audio` window-event listeners for the new trigger path.
     */
    type Props = {
        bookLabel: string;
        chapterLabel: string;
        /** Open the book/chapter picker, landing on the Book/Chapter tab
         *  respectively (sab-pwa's BookSelector/ChapterSelector pattern). */
        onBookTap?: (anchorRect: DOMRect) => void;
        onChapterTap?: (anchorRect: DOMRect) => void;
        /** Toggle the left navigation drawer. */
        onMenu?: () => void;
        /** The parallel view is on (ViewMenu switches it). */
        parallelViewActive?: boolean;
        /** Go to the player of the chapter sung, when there is one below it. */
        onSung?: (() => void) | null;
        /** The picture story that tells this chapter, when there is one. */
        storyUrl?: string | null;
    };
    let {
        bookLabel,
        chapterLabel,
        onBookTap,
        onChapterTap,
        onMenu,
        parallelViewActive = false,
        onSung = null,
        storyUrl = null
    }: Props = $props();

    import { t } from '../bw/ui-locales';
    import { rememberStoriesReturn } from '../../stores/branch-view-store';
    import { currentUiLang } from '../../stores/region-store';
    import { $parallelLeftLang as parallelLeftLangStore } from '../../stores/parallel-left-lang-store';
    import { $selectedLanguage as selectedLanguageStore } from '../../stores/language-store';
    import { displayName } from '../data/languageNames';
    import { draftFor } from '../bw/drafts';
    import { $wordCard as wordCardStore, $wordCardHere as wordCardHere, setWordCard } from '../../stores/word-card-store';

    /** The code on the language button: a draft entry shows its language's
     *  (dan-x-tanakh → dan). */
    const shortCode = (code: string) => draftFor(code)?.language ?? code;
    import { openLanguagePicker } from '../bw/open-language-picker';
    import ViewMenu from './ViewMenu.svelte';
    const uiLang = currentUiLang();
    const tr = (k: string) => t(uiLang, 'reader.' + k);

    let leftLangLabel = $derived(
        $parallelLeftLangStore === 'original' ? tr('parallelOriginal') : displayName($parallelLeftLangStore)
    );

    // Word meanings (../gilyon/wordcard.ts): on and off here; what to do is
    // said for a moment, and that a text has none for as long as it is on.
    let wordHint = $state(false);
    let hintTimer: ReturnType<typeof setTimeout> | undefined;
    function toggleWords() {
        const on = !$wordCardStore;
        setWordCard(on);
        clearTimeout(hintTimer);
        wordHint = on;
        if (on) hintTimer = setTimeout(() => (wordHint = false), 4000);
    }
    let wordsOn = $derived($wordCardStore && !parallelViewActive);
    let wordNote = $derived(
        !wordsOn ? null : $wordCardHere === false ? tr('wordCardNotHere') : wordHint && $wordCardHere ? tr('wordCardHint') : null
    );
</script>

<header class="reader-topbar">
    <div class="reader-topbar-bar">
        <div class="reader-topbar-start">
            <button
                type="button"
                class="tb-icon reader-topbar-menu-btn"
                onclick={onMenu}
                aria-label={t(uiLang, 'nav.toggleMenu')}
                title={t(uiLang, 'nav.toggleMenu')}
            >
                ☰
            </button>
            <button
                type="button"
                class="reader-topbar-select reader-topbar-select-book"
                onclick={(e) => onBookTap?.(e.currentTarget.getBoundingClientRect())}
                title={bookLabel}
            >
                <span class="reader-topbar-select-label">{bookLabel}</span>
                <span class="reader-topbar-title-caret" aria-hidden="true">▾</span>
            </button>
            <button
                type="button"
                class="reader-topbar-select reader-topbar-select-chapter"
                onclick={(e) => onChapterTap?.(e.currentTarget.getBoundingClientRect())}
                title={chapterLabel}
            >
                <span class="reader-topbar-select-label">{chapterLabel}</span>
                <span class="reader-topbar-title-caret" aria-hidden="true">▾</span>
            </button>
        </div>

        <div class="reader-topbar-center"></div>

        <div class="reader-topbar-end">
            {#if parallelViewActive}
                <button
                    type="button"
                    class="lang-btn reader-topbar-lang-btn"
                    onclick={() => openLanguagePicker('parallel-left')}
                    aria-label={tr('parallelLeftLangButton')}
                    title={tr('parallelLeftLangButton')}
                >
                    <div class="lang-icon-wrap">
                        <span class="lang-icon">&#127760;</span>
                        <span class="lang-code">{$parallelLeftLangStore === 'original' ? 'heb/grc' : shortCode($parallelLeftLangStore)}</span>
                    </div>
                    <span class="lang-name">{leftLangLabel}</span>
                </button>
            {/if}
            <button
                type="button"
                class="lang-btn reader-topbar-lang-btn"
                onclick={() => openLanguagePicker()}
                aria-label={t(uiLang, 'languageSelector.title')}
                title={t(uiLang, 'languageSelector.title')}
            >
                <div class="lang-icon-wrap">
                    <span class="lang-icon">&#127760;</span>
                    <span class="lang-code">{shortCode($selectedLanguageStore)}</span>
                </div>
                <span class="lang-name">{displayName($selectedLanguageStore)}</span>
            </button>
            {#if storyUrl}
                <a
                    class="tb-icon reader-topbar-story-btn"
                    href={storyUrl}
                    onclick={() => rememberStoriesReturn(window.location.pathname, `${bookLabel} ${chapterLabel}`)}
                    aria-label={t(uiLang, 'nav.storyLink')}
                    title={t(uiLang, 'nav.storyLink')}
                >
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <rect x="3" y="3" width="18" height="18" rx="2" />
                        <circle cx="8.5" cy="8.5" r="1.5" />
                        <path d="M21 15l-5-5L5 21" />
                    </svg>
                </a>
            {/if}
            {#if onSung}
                <button
                    type="button"
                    class="tb-icon reader-topbar-sung-btn"
                    onclick={onSung}
                    aria-label={t(uiLang, 'nav.listenSung')}
                    title={t(uiLang, 'nav.listenSung')}
                >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M9 18V5l12-2v13" />
                        <circle cx="6" cy="18" r="3" />
                        <circle cx="18" cy="16" r="3" />
                    </svg>
                </button>
            {/if}
            {#if !parallelViewActive}
                <button
                    type="button"
                    class="tb-icon reader-topbar-word-btn"
                    class:active={wordsOn}
                    class:unavailable={wordsOn && $wordCardHere === false}
                    aria-pressed={wordsOn}
                    aria-label={tr('wordCard')}
                    title={tr('wordCard')}
                    onclick={toggleWords}
                >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M4 17 8.5 6 13 17M5.6 13.5h5.8" /><path d="M15 20.5h6M18 17.5V9M15.5 11.5 18 9l2.5 2.5" />
                    </svg>
                </button>
            {/if}
            <ViewMenu />
        </div>
    </div>
    {#if wordNote}
        <p class="reader-topbar-note" role="status">{wordNote}</p>
    {/if}
</header>
