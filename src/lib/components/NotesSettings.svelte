<script lang="ts">
    // /settings/notes: the visitor's own choice of Gilyon notes (Custom). The
    // reader's View menu (src/lib/reader/ViewMenu.svelte) offers Text only
    // and the presets of config/gilyon.toml; this page has every switch.
    // Changing one makes the choice Custom. Notes show in the text view, so
    // a choice here also leaves the parallel view.
    import { onMount } from 'svelte';
    import { navigate } from 'astro:transitions/client';
    import { t, localeCode } from '../bw/ui-locales';
    import { currentUiLang } from '../../stores/region-store';
    import { getBookByCode } from '../bw/bible-books';
    import { GILYON_CHOICES, GILYON_KINDS } from '../gilyon/config';
    import {
        gilyonChoice,
        gilyonPrefs,
        setGilyonChoice,
        setGilyonKind,
        setGilyonCollection,
        setGilyonOtherLanguages,
        resetGilyonPrefs
    } from '../gilyon/prefs';
    import { adaptedCollections, loadCatalogue, type CollectionInfo } from '../gilyon/load';
    import { choiceLabel, NOTES_RETURN_KEY } from '../gilyon/labels';
    import { setParallelView } from '../../stores/parallel-view-store';

    const uiLang = currentUiLang();
    const lang = localeCode(uiLang);
    const tr = (k: string) => t(uiLang, 'reader.' + k);

    let collections = $state<CollectionInfo[] | null>(null);
    let failed = $state(false);

    onMount(() => {
        loadCatalogue()
            .then((c) => (collections = [...c.collections, ...adaptedCollections()]))
            .catch(() => (failed = true));
    });

    const languageNames = (() => {
        try {
            return new Intl.DisplayNames([lang, 'en'], { type: 'language' });
        } catch {
            return null;
        }
    })();
    const languageName = (code: string) => languageNames?.of(code) ?? code;

    function titleOf(c: CollectionInfo): string {
        return c.title[lang] || c.title.en || Object.values(c.title)[0] || c.key;
    }

    /** "Joshua", "Genesis – Deuteronomy (5)". */
    function booksOf(c: CollectionInfo): string {
        const name = (code: string) => {
            const b = getBookByCode(code);
            return b ? (lang === 'fr' ? b.nameFr : b.name) : code;
        };
        if (!c.books.length) return '';
        if (c.books.length === 1) return name(c.books[0]);
        return `${name(c.books[0])} – ${name(c.books[c.books.length - 1])} (${c.books.length})`;
    }

    /** Back to the chapter this page was opened from, else the home page. */
    function back() {
        let to = '/';
        try {
            const saved = sessionStorage.getItem(NOTES_RETURN_KEY);
            if (saved && saved.startsWith('/')) to = saved;
        } catch {
            /* private mode */
        }
        navigate(to);
    }

    let off = $derived($gilyonChoice === 'off');

    // Any change here is a choice of notes, which the parallel view doesn't show.
    function textView() {
        setParallelView(false);
    }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="notes-settings" onchange={textView}>
    <button type="button" class="notes-back" onclick={back}>‹ {tr('gilyonBack')}</button>
    <h1>{tr('gilyonPageTitle')}</h1>
    <p class="notes-intro">
        {tr('gilyonPageIntro')}
        <a href="https://gilyon.org" target="_blank" rel="noopener noreferrer">gilyon.org</a>
    </p>

    <div class="notes-choices" role="radiogroup" aria-label={tr('gilyonNotes')}>
        {#each GILYON_CHOICES as choice (choice)}
            <label class="notes-choice" class:selected={$gilyonChoice === choice}>
                <input
                    type="radio"
                    name="gilyon-choice"
                    value={choice}
                    checked={$gilyonChoice === choice}
                    onchange={() => setGilyonChoice(choice)}
                />
                {choiceLabel(uiLang, choice)}
            </label>
        {/each}
    </div>

    <fieldset class="notes-group" class:dim={off}>
        <legend>{tr('gilyonKinds')}</legend>
        {#each GILYON_KINDS as kind (kind)}
            <label class="notes-row">
                <input
                    type="checkbox"
                    checked={!off && $gilyonPrefs.kinds[kind]}
                    onchange={(e) => setGilyonKind(kind, (e.currentTarget as HTMLInputElement).checked)}
                />
                <span>
                    <span class="notes-name">{tr('gilyonKind_' + kind)}</span>
                    <span class="notes-desc">{tr('gilyonKindDesc_' + kind)}</span>
                </span>
            </label>
        {/each}
        <label class="notes-row notes-other">
            <input
                type="checkbox"
                checked={!off && $gilyonPrefs.otherLanguages}
                onchange={(e) => setGilyonOtherLanguages((e.currentTarget as HTMLInputElement).checked)}
            />
            <span class="notes-name">{tr('gilyonOtherLanguages')}</span>
        </label>
    </fieldset>

    <fieldset class="notes-group" class:dim={off}>
        <legend>{tr('gilyonCollections')}</legend>
        {#if failed}
            <p class="notes-desc">{tr('gilyonCollectionsNone')}</p>
        {:else if !collections}
            <p class="notes-desc">{tr('loading')}</p>
        {:else}
            {#each collections as c (c.key)}
                <label class="notes-row">
                    <input
                        type="checkbox"
                        checked={!off && $gilyonPrefs.collections[c.key] !== false}
                        onchange={(e) => setGilyonCollection(c.key, (e.currentTarget as HTMLInputElement).checked)}
                    />
                    <span>
                        <span class="notes-name">{titleOf(c)}</span>
                        <span class="notes-desc">
                            {c.languages.length ? c.languages.map(languageName).join(', ') : tr('gilyonNamesOnly')}
                            {#if booksOf(c)}· {booksOf(c)}{/if}
                            {#if c.license}· {c.license}{/if}
                        </span>
                    </span>
                </label>
            {/each}
        {/if}
    </fieldset>

    <button type="button" class="notes-reset" onclick={resetGilyonPrefs}>{tr('gilyonReset')}</button>
</div>

<style>
    .notes-settings {
        max-width: 40rem;
        margin: 0 auto;
        padding: 1rem 1.25rem 3rem;
    }
    h1 {
        font-size: 1.5rem;
        font-weight: 700;
        margin: 0.75rem 0 0.4rem;
    }
    .notes-intro {
        opacity: 0.8;
        margin: 0 0 1.25rem;
        line-height: 1.5;
    }
    .notes-intro a,
    .notes-back,
    .notes-reset {
        color: #2f6fb0;
    }
    .notes-back,
    .notes-reset {
        background: none;
        border: 0;
        padding: 0.25rem 0;
        font: inherit;
        cursor: pointer;
    }
    .notes-choices {
        display: flex;
        flex-wrap: wrap;
        gap: 0.4rem;
        margin-bottom: 1.25rem;
    }
    .notes-choice {
        display: inline-flex;
        align-items: center;
        padding: 0.4rem 0.9rem;
        border: 1px solid rgba(0, 11, 99, 0.2);
        border-radius: 999px;
        cursor: pointer;
        user-select: none;
    }
    .notes-choice input {
        position: absolute;
        opacity: 0;
        pointer-events: none;
    }
    .notes-choice.selected {
        background: #2f6fb0;
        border-color: #2f6fb0;
        color: #fff;
    }
    .notes-choice:has(input:focus-visible) {
        outline: 2px solid #2f6fb0;
        outline-offset: 2px;
    }
    .notes-group {
        border: 0;
        border-top: 1px solid rgba(0, 11, 99, 0.12);
        padding: 0.75rem 0 0.5rem;
        margin: 0 0 0.75rem;
        transition: opacity 150ms;
    }
    .notes-group.dim {
        opacity: 0.55;
    }
    legend {
        font-weight: 600;
        font-size: 0.8rem;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        opacity: 0.7;
        padding: 0 0 0.25rem;
    }
    .notes-row {
        display: flex;
        align-items: flex-start;
        gap: 0.65rem;
        padding: 0.45rem 0;
        cursor: pointer;
    }
    .notes-row input {
        margin-top: 0.25rem;
        accent-color: #2f6fb0;
        flex: none;
    }
    .notes-name {
        display: block;
    }
    .notes-desc {
        display: block;
        font-size: 0.85em;
        opacity: 0.65;
    }
    .notes-other {
        margin-top: 0.35rem;
    }
</style>
