<script lang="ts">
    /**
     * The chapter sung: a card in the manner of the players other music
     * services let sites embed, with the mark and colours of who sings it
     * (../bw/sung.ts). Our own code (their pages can't be framed); its props
     * are what an embed's address could carry, so that a real one can take
     * its place.
     *
     * Nothing is fetched from them before play is pressed.
     */
    import { t } from '../bw/ui-locales';
    import { currentUiLang } from '../../stores/region-store';
    import {
        $audioPlayState as audioPlayState,
        $audioPosition as audioPosition,
        pausePlayback,
        resumePlayback,
        seekTo
    } from '../../stores/audio-store';
    import { sungChoice, type SungChoice } from '../bw/singing-bible';
    import type { SungSource } from '../bw/sung';
    import { $sungPlaying as sungPlaying, $sungFailed as sungFailed, playSung, sameSong, savedChoice, saveChoice } from './singing-audio';

    type Props = {
        source: SungSource;
        iso: string;
        book: string;
        chapter: number;
        /** "John 3", in the reader's language. */
        title: string;
        style?: string;
        voice?: 'male' | 'female';
    };
    let { source, iso, book, chapter, title, style, voice }: Props = $props();

    const uiLang = currentUiLang();
    const tr = (k: string, name = '') => t(uiLang, 'reader.' + k).replace('{name}', name);

    let options = $derived(source.options(iso, book, chapter));
    let picked = $state<{ iso: string; choice: SungChoice } | null>(null);
    let choice = $derived.by(() => {
        if (!options) return null;
        if (picked?.iso === iso) return sungChoice(options, picked.choice);
        const saved = savedChoice(iso, options);
        return sungChoice(options, { style: style ?? saved.style, voice: voice ?? saved.voice });
    });
    let song = $derived(choice && { source: source.id, iso, book, chapter, ...choice });

    let here = $derived(sameSong($sungPlaying, song));
    let playing = $derived(here && $audioPlayState !== 'idle');
    let loading = $derived(playing && !($audioPosition.time > 0));
    let failed = $derived(sameSong($sungFailed, song));
    let duration = $derived(here && !loading ? $audioPosition.duration : 0);
    /** Where the bar is being dragged to; the song moves when it is let go. */
    let dragged = $state<number | null>(null);
    let time = $derived(dragged ?? (here ? $audioPosition.time : 0));
    let link = $derived(choice && source.pageUrl(iso, book, chapter, choice));

    // The floating mini player gives way while this card shows the song.
    let card = $state<HTMLElement>();
    let inView = $state(false);
    $effect(() => {
        if (!card) return;
        const seen = new IntersectionObserver(([e]) => (inView = e.isIntersecting), { threshold: 0.6 });
        seen.observe(card);
        return () => {
            seen.disconnect();
            inView = false;
        };
    });
    $effect(() => {
        document.body.classList.toggle('sung-card-bar', here && inView);
        return () => document.body.classList.remove('sung-card-bar');
    });

    const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

    function toggle() {
        if (!song) return;
        if (playing) pausePlayback();
        else if (here) resumePlayback();
        else playSung(song, title);
    }

    function choose(change: Partial<SungChoice>) {
        if (!choice) return;
        const wasPlaying = playing;
        const next = { ...choice, ...change };
        picked = { iso, choice: next };
        saveChoice(iso, next);
        // Another recording, of another length: from its start.
        if (wasPlaying) playSung({ source: source.id, iso, book, chapter, ...next }, title);
    }
</script>

{#if options && choice}
    <section class="sung {source.id}" bind:this={card} aria-label={tr('sungLabel', source.name)}>
        <img class="mark" src={source.mark} alt="" width="96" height="96" />
        <div class="head">
            <div class="title" dir="auto">{title}</div>
            {#if source.ai}
                <div class="sub" dir="auto">{source.name}</div>
                <div class="sub">{tr('sungAi')}</div>
            {:else}
                <div class="sub">{tr('sungWordForWord')} · <span dir="auto">{options.edition}</span></div>
            {/if}
        </div>
        {#if link && source.site}
        <a class="logo" href={link} target="_blank" rel="noopener" aria-label={tr('sungOpen', source.site)} title={tr('sungOpen', source.site)}>
            {#if source.logo}<img src={source.logo} alt={source.site} width="102" height="40" />{:else}{source.site}{/if}
        </a>
        {/if}
        {#if options.styles.length || options.voices.length}
        <div class="picks">
            {#if options.styles.length > 1}
                <select aria-label={tr('sungStyle')} value={choice.style} onchange={(e) => choose({ style: e.currentTarget.value })}>
                    {#each options.styles as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
                </select>
            {:else if options.styles.length}
                <span class="only">{options.styles[0].name}</span>
            {/if}
            {#if options.voices.length > 1}
                <select
                    aria-label={tr('sungVoice')}
                    value={choice.voice}
                    onchange={(e) => choose({ voice: e.currentTarget.value as SungChoice['voice'] })}
                >
                    {#each options.voices as v (v)}<option value={v}>{tr(v === 'male' ? 'sungMale' : 'sungFemale')}</option>{/each}
                </select>
            {/if}
        </div>
        {/if}
        <div class="bar" dir="ltr">
            <button type="button" class="play" onclick={toggle} aria-label={t(uiLang, playing ? 'audioPlayer.pause' : 'audioPlayer.play')} aria-busy={loading}>
                {#if loading}
                    <span class="spin" aria-hidden="true"></span>
                {:else if playing}
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M7 5h3.6v14H7zM13.4 5H17v14h-3.6z" /></svg>
                {:else}
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
                {/if}
            </button>
            {#if failed}
                <span class="failed" role="alert" dir="auto">{tr('sungFailed')}</span>
            {:else}
                <span class="time">{clock(time)}</span>
                <input
                    type="range"
                    min="0"
                    max={duration || 1}
                    step="1"
                    value={duration ? time : 0}
                    disabled={!duration}
                    aria-label={tr('sungPosition')}
                    aria-valuetext={clock(time)}
                    style:--done={duration ? `${(time / duration) * 100}%` : '0%'}
                    oninput={(e) => (dragged = Number(e.currentTarget.value))}
                    onchange={(e) => {
                        seekTo(Number(e.currentTarget.value));
                        dragged = null;
                    }}
                />
                <span class="time">{duration ? clock(duration) : '–:––'}</span>
            {/if}
        </div>
    </section>
{/if}

<style>
    /* Its own look in every theme, as an embedded player would have. */
    .sung {
        --tint: #00877d;
        --tint-deep: #006f66;
        display: grid;
        grid-template: 'mark head logo' auto 'mark picks picks' auto 'mark bar bar' auto / 96px minmax(0, 1fr) auto;
        column-gap: 16px;
        row-gap: 8px;
        align-items: center;
        box-sizing: border-box;
        width: 100%;
        max-width: 620px;
        margin: 0 auto;
        padding: 14px 16px;
        border: 1px solid #d9e2e1;
        border-radius: 12px;
        background: #fff;
        color: #2b2b2b;
        color-scheme: light;
        font:
            15px/1.35 system-ui,
            -apple-system,
            'Segoe UI',
            Roboto,
            sans-serif;
        text-align: start;
        scroll-margin: 40vh 0;
    }
    .sung.musical {
        --tint: #2f6bb3;
        --tint-deep: #24558f;
    }
    .mark {
        grid-area: mark;
        width: 96px;
        height: 96px;
        object-fit: contain;
    }
    .head {
        grid-area: head;
        min-width: 0;
    }
    .title {
        font-size: 18px;
        font-weight: 700;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .sub {
        font-size: 13px;
        color: #5a5a5a;
    }
    .logo {
        grid-area: logo;
        align-self: start;
        border-radius: 6px;
        color: var(--tint-deep);
        font-size: 14px;
        font-weight: 600;
    }
    .logo img {
        display: block;
        width: 102px;
        height: 40px;
        object-fit: contain;
    }
    .picks {
        grid-area: picks;
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
    }
    select,
    .only {
        max-width: 100%;
        padding: 5px 8px;
        border: 1px solid #c9d3d2;
        border-radius: 8px;
        background: #fff;
        color: inherit;
        font: inherit;
        font-size: 14px;
    }
    .only {
        border-color: transparent;
        padding-inline: 0;
    }
    .bar {
        grid-area: bar;
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
    }
    .play {
        flex: none;
        display: grid;
        place-items: center;
        width: 44px;
        height: 44px;
        padding: 0;
        border: 0;
        border-radius: 50%;
        background: var(--tint);
        color: #fff;
        cursor: pointer;
    }
    .play:hover {
        background: var(--tint-deep);
    }
    .play:focus-visible,
    .logo:focus-visible,
    select:focus-visible,
    input:focus-visible {
        outline: 2px solid #2b2b2b;
        outline-offset: 2px;
    }
    .time {
        flex: none;
        font-size: 13px;
        font-variant-numeric: tabular-nums;
        color: #5a5a5a;
    }
    .failed {
        font-size: 14px;
        color: #a12622;
    }
    input[type='range'] {
        flex: 1;
        min-width: 0;
        height: 24px;
        margin: 0;
        appearance: none;
        -webkit-appearance: none;
        background: linear-gradient(to right, var(--tint) var(--done), #dbe4e3 var(--done)) center / 100% 4px no-repeat;
        cursor: pointer;
    }
    input[type='range']:disabled {
        cursor: default;
    }
    input[type='range']::-webkit-slider-thumb {
        appearance: none;
        -webkit-appearance: none;
        width: 14px;
        height: 14px;
        border-radius: 50%;
        background: var(--tint);
    }
    input[type='range']::-moz-range-thumb {
        width: 14px;
        height: 14px;
        border: 0;
        border-radius: 50%;
        background: var(--tint);
    }
    input[type='range']:disabled::-webkit-slider-thumb {
        visibility: hidden;
    }
    input[type='range']:disabled::-moz-range-thumb {
        visibility: hidden;
    }
    .spin {
        width: 20px;
        height: 20px;
        border: 3px solid rgba(255, 255, 255, 0.4);
        border-top-color: #fff;
        border-radius: 50%;
        animation: sung-spin 0.9s linear infinite;
    }
    @keyframes sung-spin {
        to {
            transform: rotate(360deg);
        }
    }
    @media (prefers-reduced-motion: reduce) {
        .spin {
            animation-duration: 3s;
        }
    }
    @media (max-width: 480px) {
        .sung {
            grid-template: 'mark head' auto 'logo picks' auto 'bar bar' auto / 64px minmax(0, 1fr);
            column-gap: 12px;
            padding: 12px;
        }
        .mark {
            width: 56px;
            height: 56px;
        }
        .logo {
            align-self: center;
            font-size: 13px;
            white-space: nowrap;
        }
        .logo img {
            width: 64px;
            height: 26px;
        }
    }
</style>
