<script lang="ts">
    /** The chapter sung, below its text: one player, and a switch above it
     *  where more than one has the chapter. */
    import { t } from '../bw/ui-locales';
    import { currentUiLang } from '../../stores/region-store';
    import type { SungSource } from '../bw/sung';
    import { savedSource, saveSource } from './singing-audio';
    import SingingPlayer from './SingingPlayer.svelte';

    type Props = { sources: SungSource[]; iso: string; book: string; chapter: number; title: string };
    let { sources, iso, book, chapter, title }: Props = $props();

    const uiLang = currentUiLang();
    let chosen = $state(savedSource());
    let source = $derived(sources.find((s) => s.id === chosen) ?? sources[0]);

    // (A song that is playing goes on until play is pressed on the other card.)
    function choose(id: SungSource['id']) {
        chosen = id;
        saveSource(id);
    }
</script>

{#if source}
    <div class="sung-chapter">
        {#if sources.length > 1}
            <fieldset>
                <legend>{t(uiLang, 'reader.sungBy')}</legend>
                {#each sources as s (s.id)}
                    <label class:on={s.id === source.id}>
                        <input type="radio" name="sung-source" value={s.id} checked={s.id === source.id} onchange={() => choose(s.id)} />
                        {s.name}
                    </label>
                {/each}
            </fieldset>
        {/if}
        {#key source.id}
            <SingingPlayer {source} {iso} {book} {chapter} {title} />
        {/key}
    </div>
{/if}

<style>
    .sung-chapter {
        max-width: 620px;
        margin: 28px auto;
        font:
            14px/1.35 system-ui,
            -apple-system,
            'Segoe UI',
            Roboto,
            sans-serif;
    }
    fieldset {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        margin: 0 0 10px;
        padding: 0;
        border: 0;
        min-width: 0;
    }
    legend {
        float: inline-start;
        padding: 0;
        margin-inline-end: 4px;
        opacity: 0.75;
    }
    label {
        position: relative;
        padding: 6px 12px;
        border: 1px solid transparent;
        border-radius: 999px;
        cursor: pointer;
    }
    label.on {
        border-color: currentColor;
        font-weight: 600;
    }
    label:focus-within:has(:focus-visible) {
        outline: 2px solid currentColor;
        outline-offset: 2px;
    }
    input {
        position: absolute;
        inset: 0;
        margin: 0;
        opacity: 0;
        cursor: pointer;
    }
</style>
