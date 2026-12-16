<script lang="ts">
    /**
     * The reader's View menu (top bar): how the chapter is shown. Either the
     * text with Gilyon notes — Text only, a preset of config/gilyon.toml
     * (Reading, Study, Translator) or Custom (/settings/notes) — or the
     * parallel view, which shows no notes. One choice at a time; the notes
     * choice is kept while the parallel view is on, so leaving it returns to
     * the same notes. Below them, on its own: the word card (a tap on a word
     * shows the Hebrew or Greek behind it), off unless turned on.
     */
    import { navigate } from 'astro:transitions/client';
    import { t } from '../bw/ui-locales';
    import { currentUiLang } from '../../stores/region-store';
    import { $parallelView as parallelViewStore, setParallelView } from '../../stores/parallel-view-store';
    import { $wordCard as wordCardStore, $wordCardHere as wordCardHere, setWordCard } from '../../stores/word-card-store';
    import { GILYON_CHOICES } from '../gilyon/config';
    import { gilyonChoice, gilyonCollections, gilyonHasCustom, setGilyonChoice } from '../gilyon/prefs';
    import { choiceLabel, rememberReturn, NOTES_SETTINGS_PATH } from '../gilyon/labels';

    const uiLang = currentUiLang();
    const tr = (k: string) => t(uiLang, 'reader.' + k);

    /** Each choice's icon (24×24, stroked): the inside of an <svg>. A preset
     *  added in config/gilyon.toml without one here gets the notes bubble. */
    const ICONS: Record<string, string> = {
        // a page of text
        off: '<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M8.5 8h7M8.5 12h7M8.5 16h4"/>',
        // an open book
        reading:
            '<path d="M2.5 5.5c3-1.2 6-1 9.5 1 3.5-2 6.5-2.2 9.5-1v13c-3-1.2-6-1-9.5 1-3.5-2-6.5-2.2-9.5-1z"/><path d="M12 6.5v13"/>',
        // two speech bubbles
        voices:
            '<path d="M3 5.5A1.5 1.5 0 0 1 4.5 4h9A1.5 1.5 0 0 1 15 5.5v5a1.5 1.5 0 0 1-1.5 1.5H9l-3.5 3v-3h-1A1.5 1.5 0 0 1 3 10.5z"/><path d="M17.5 9H19.5A1.5 1.5 0 0 1 21 10.5v5a1.5 1.5 0 0 1-1.5 1.5h-1v3L15 17h-4.5A1.5 1.5 0 0 1 9 15.5V15"/>',
        // lines under a magnifying glass
        study: '<path d="M4 5h10M4 9h7M4 13h4"/><circle cx="15" cy="14.5" r="4"/><path d="m18 17.5 3 3"/>',
        // "A" and a character: languages
        translator:
            '<path d="M3 5.5h8M7 3.5v2M5 5.5c.3 3.5 2.5 6.3 6 7.5M9.5 5.5c-.6 3.5-3 6.3-6.5 7.5"/><path d="m13 21 4-9 4 9M14.4 18h5.2"/>',
        // sliders
        custom:
            '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
        // two columns
        // a letter in a tapped word
        word: '<path d="M4 17 8.5 6 13 17M5.6 13.5h5.8"/><path d="M15 20.5h6M18 17.5V9M15.5 11.5 18 9l2.5 2.5"/>',
        parallel: '<rect x="3" y="4" width="8" height="16" rx="1.5"/><rect x="13" y="4" width="8" height="16" rx="1.5"/>'
    };
    const NOTES_ICON =
        '<path d="M4.5 4h15a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5H12l-4.5 3.5V17h-3A1.5 1.5 0 0 1 3 15.5v-10A1.5 1.5 0 0 1 4.5 4Z"/><path d="M7.5 8.5h9M7.5 12h6"/>';
    const iconOf = (choice: string) => ICONS[choice] ?? NOTES_ICON;

    let open = $state(false);
    let rootEl: HTMLElement | undefined = $state();

    let current = $derived($parallelViewStore ? 'parallel' : $gilyonChoice);
    let notesHere = $derived($gilyonCollections.length > 0);

    function choose(choice: string) {
        open = false;
        if (choice === 'parallel') {
            setParallelView(true);
            return;
        }
        // Custom the first time: its choices are made on its page.
        const firstCustom = choice === 'custom' && !$gilyonHasCustom;
        setParallelView(false);
        setGilyonChoice(choice);
        if (firstCustom) openCustom();
    }

    /** On or off; the parallel view has no cards, so turning it on leaves that. */
    function toggleWordCard() {
        const on = !$wordCardStore || $parallelViewStore;
        if (on) setParallelView(false);
        setWordCard(on);
        if (!on) open = false;
    }
    let wordCardOn = $derived($wordCardStore && !$parallelViewStore);

    function openCustom() {
        open = false;
        rememberReturn();
        navigate(NOTES_SETTINGS_PATH);
    }

    function onWindowPointer(e: PointerEvent) {
        if (open && rootEl && !rootEl.contains(e.target as Node)) open = false;
    }
    function onWindowKey(e: KeyboardEvent) {
        if (open && e.key === 'Escape') open = false;
    }
</script>

{#snippet icon(choice: string, size: number)}
    <svg
        class="view-menu-icon"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true">{@html iconOf(choice)}</svg
    >
{/snippet}

<svelte:window onpointerdown={onWindowPointer} onkeydown={onWindowKey} />

<div class="view-menu" bind:this={rootEl}>
    <button
        type="button"
        class="tb-icon reader-topbar-parallel-btn"
        class:active={current !== 'off'}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={tr('gilyonView')}
        title={tr('gilyonView')}
        onclick={() => (open = !open)}
    >
        {@render icon(current, 18)}
        <span class="view-menu-caret" aria-hidden="true">▾</span>
    </button>

    {#if open}
        <div class="view-menu-list" role="menu" aria-label={tr('gilyonView')}>
            {#each GILYON_CHOICES as choice (choice)}
                <div class="view-menu-row">
                    <button
                        type="button"
                        role="menuitemradio"
                        aria-checked={current === choice}
                        class="view-menu-item"
                        onclick={() => choose(choice)}
                    >
                        {@render icon(choice, 20)}
                        {choiceLabel(uiLang, choice)}
                    </button>
                    {#if choice === 'custom'}
                        <button type="button" class="view-menu-edit" onclick={openCustom}>{tr('gilyonEdit')} ›</button>
                    {/if}
                </div>
                {#if choice === 'off' && !notesHere}
                    <p class="view-menu-note">{tr('gilyonNoneHere')}</p>
                {/if}
            {/each}
            <hr />
            <div class="view-menu-row">
                <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={current === 'parallel'}
                    class="view-menu-item"
                    onclick={() => choose('parallel')}
                >
                    {@render icon('parallel', 20)}
                    {t(uiLang, 'nav.parallelView')}
                </button>
            </div>
            <hr />
            <div class="view-menu-row">
                <button type="button" role="menuitemcheckbox" aria-checked={wordCardOn} class="view-menu-item" onclick={toggleWordCard}>
                    {@render icon('word', 20)}
                    {tr('wordCard')}
                    <span class="view-menu-check" aria-hidden="true">{wordCardOn ? '✓' : ''}</span>
                </button>
            </div>
            {#if wordCardOn}
                <p class="view-menu-note">{tr($wordCardHere === false ? 'wordCardNotHere' : 'wordCardHint')}</p>
            {/if}
        </div>
    {/if}
</div>

<style>
    .view-menu {
        position: relative;
        display: inline-flex;
    }
    .view-menu > button {
        display: inline-flex;
        align-items: center;
        gap: 0.15em;
    }
    .view-menu-caret {
        font-size: 0.6em;
        opacity: 0.8;
    }
    .view-menu-list {
        position: absolute;
        top: calc(100% + 6px);
        inset-inline-end: 0;
        z-index: 60;
        min-width: 13.5rem;
        padding: 0.35rem 0;
        background: #fff;
        color: #1b1f3b;
        border-radius: 10px;
        box-shadow:
            0 6px 24px rgba(0, 11, 99, 0.18),
            0 0 0 1px rgba(0, 11, 99, 0.08);
        font-size: 0.95rem;
    }
    .view-menu-row {
        display: flex;
        align-items: center;
    }
    .view-menu-item {
        flex: 1;
        display: flex;
        align-items: center;
        gap: 0.6rem;
        padding: 0.55rem 0.9rem;
        background: none;
        border: 0;
        color: inherit;
        font: inherit;
        text-align: start;
        cursor: pointer;
    }
    .view-menu-item:hover,
    .view-menu-item:focus-visible,
    .view-menu-edit:hover,
    .view-menu-edit:focus-visible {
        background: rgba(47, 111, 176, 0.08);
        outline: none;
    }
    .view-menu-item .view-menu-icon {
        flex: none;
        opacity: 0.7;
    }
    .view-menu-item[aria-checked='true'] {
        background: rgba(47, 111, 176, 0.1);
        color: #2f6fb0;
    }
    .view-menu-item[aria-checked='true'] .view-menu-icon {
        opacity: 1;
    }
    [aria-checked='true'] {
        font-weight: 600;
    }
    .view-menu-edit {
        background: none;
        border: 0;
        color: #2f6fb0;
        font: inherit;
        font-size: 0.9em;
        padding: 0.55rem 0.9rem;
        cursor: pointer;
        white-space: nowrap;
    }
    .view-menu-check {
        margin-inline-start: auto;
    }
    .view-menu-note {
        margin: 0 0.9rem 0.3rem 2.95rem;
        font-size: 0.8em;
        opacity: 0.6;
    }
    hr {
        border: 0;
        border-top: 1px solid rgba(0, 11, 99, 0.1);
        margin: 0.35rem 0;
    }
</style>
