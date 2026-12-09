<script lang="ts">
    /**
     * The reader's View menu (top bar): how the chapter is shown. Either the
     * text with Gilyon notes — Text only, a preset of config/gilyon.toml
     * (Reading, Study, Translator) or Custom (/settings/notes) — or the
     * parallel view, which shows no notes. One choice at a time; the notes
     * choice is kept while the parallel view is on, so leaving it returns to
     * the same notes.
     */
    import { navigate } from 'astro:transitions/client';
    import { t } from '../bw/ui-locales';
    import { currentUiLang } from '../../stores/region-store';
    import { $parallelView as parallelViewStore, setParallelView } from '../../stores/parallel-view-store';
    import { GILYON_CHOICES } from '../gilyon/config';
    import { gilyonChoice, gilyonCollections, gilyonHasCustom, setGilyonChoice } from '../gilyon/prefs';
    import { choiceLabel, rememberReturn, NOTES_SETTINGS_PATH } from '../gilyon/labels';

    const uiLang = currentUiLang();
    const tr = (k: string) => t(uiLang, 'reader.' + k);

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
        {#if current === 'parallel'}
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="4" width="8" height="16" rx="1.5" />
                <rect x="13" y="4" width="8" height="16" rx="1.5" />
            </svg>
        {:else if current === 'off'}
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="5" y="3" width="14" height="18" rx="1.5" />
                <path d="M8.5 8h7M8.5 12h7M8.5 16h4" />
            </svg>
        {:else}
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M4.5 4h15a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5H12l-4.5 3.5V17h-3A1.5 1.5 0 0 1 3 15.5v-10A1.5 1.5 0 0 1 4.5 4Z" />
                <path d="M7.5 8.5h9M7.5 12h6" />
            </svg>
        {/if}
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
                        <span class="view-menu-dot" aria-hidden="true"></span>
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
                    <span class="view-menu-dot" aria-hidden="true"></span>
                    {t(uiLang, 'nav.parallelView')}
                </button>
            </div>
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
    .view-menu-dot {
        width: 0.85rem;
        height: 0.85rem;
        flex: none;
        border-radius: 50%;
        border: 1.5px solid rgba(0, 11, 99, 0.35);
    }
    [aria-checked='true'] .view-menu-dot {
        border-color: #2f6fb0;
        background: radial-gradient(circle, #2f6fb0 45%, transparent 50%);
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
    .view-menu-note {
        margin: 0 0.9rem 0.3rem 2.35rem;
        font-size: 0.8em;
        opacity: 0.6;
    }
    hr {
        border: 0;
        border-top: 1px solid rgba(0, 11, 99, 0.1);
        margin: 0.35rem 0;
    }
</style>
