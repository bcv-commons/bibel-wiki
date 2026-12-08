<script lang="ts">
    // The home page's "Suggested" row: the visitor's browser languages and
    // the main languages of their country (src/lib/bw/suggested-languages.ts).
    // Renders nothing until there is something to suggest.
    import { onMount } from 'svelte';
    import { t, localeCode } from '../bw/ui-locales';
    import { currentUiLang } from '../../stores/region-store';
    import { loadSuggestions, type Suggestions } from '../bw/suggested-languages';
    import { prefetchPkfText } from '../reader/prefetch';

    const uiLang = currentUiLang();
    let suggestions = $state<Suggestions | null>(null);

    onMount(() => {
        loadSuggestions().then((s) => (suggestions = s));
    });

    const regionName = $derived(
        suggestions?.region
            ? (suggestions.region.name[localeCode(uiLang)] ?? suggestions.region.name.en)
            : null,
    );
</script>

{#if suggestions && (suggestions.languages.length > 0 || suggestions.region)}
    <section class="home-suggested" aria-labelledby="home-suggested-label">
        <h2 id="home-suggested-label" class="home-suggested-label">{t(uiLang, 'picker.suggested')}</h2>
        <div class="home-suggested-list">
            {#each suggestions.languages as lang (lang.iso)}
                <a
                    class="home-suggested-chip"
                    href={`/${lang.iso}`}
                    data-lang={lang.iso}
                    onpointerenter={() => prefetchPkfText(lang.iso)}
                >
                    <span class="home-suggested-name">{lang.vernacular}</span>
                    {#if lang.name !== lang.vernacular}
                        <span class="home-suggested-alt">{lang.name}</span>
                    {/if}
                </a>
            {/each}
            {#if suggestions.region && regionName}
                <a class="home-suggested-chip home-suggested-region" href={`/r/${suggestions.region.id}/`}>
                    <span class="home-suggested-name">{regionName}</span>
                    <span class="home-suggested-alt" aria-hidden="true">→</span>
                </a>
            {/if}
        </div>
    </section>
{/if}
