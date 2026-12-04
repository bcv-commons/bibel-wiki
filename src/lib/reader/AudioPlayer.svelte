<script lang="ts">
    /**
     * The reader's audio bar: rewind-15 / play-pause / forward-15 / speed /
     * scrubbable progress bar / time label. It has no <audio> element of its
     * own: it shows, and drives, the app's one audio engine
     * (stores/audio-store.ts), so reader audio gets the same iPhone handling,
     * lock-screen controls and recovery as story audio, and keeps playing
     * when the reader is left.
     *
     * The audio may be on another chapter than the one on screen (it carries
     * on when the reader moves): the bar then shows the chapter that is
     * playing, a way back to it, and a button to play the one on screen.
     */
    import {
        $audioPlayState as audioPlayState,
        $audioPosition as audioPosition,
        $playbackRate as playbackRate,
        nextPlaybackRate,
        pausePlayback,
        resumePlayback,
        seekTo,
        setPlaybackRate,
        skipBy,
    } from '../../stores/audio-store';

    type Props = {
        /** The chapter on screen, e.g. "John 3". */
        label?: string;
        /** The reader's audio is loaded (playing or paused). */
        active: boolean;
        /** …and it is this chapter's. */
        current: boolean;
        /** The chapter that is playing, when it is another one. */
        playingLabel?: string;
        /** Start the chapter on screen. */
        onPlay: () => void;
        /** Show the chapter that is playing. */
        onShowPlaying: () => void;
    };
    let { label = '', active, current, playingLabel = '', onPlay, onShowPlaying }: Props = $props();

    let playing = $derived(active && $audioPlayState !== 'idle');
    let currentTime = $derived(active ? $audioPosition.time : 0);
    let duration = $derived(active ? $audioPosition.duration : 0);
    let elsewhere = $derived(active && !current);

    function togglePlay() {
        if (!active) onPlay();
        else if (playing) pausePlayback();
        else resumePlayback();
    }
    function skip(seconds: number) {
        if (active) skipBy(seconds);
    }
    function seek(e: MouseEvent) {
        if (!active || !duration) return;
        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        seekTo(frac * duration);
    }
    function seekKey(e: KeyboardEvent) {
        if (!active || !duration) return;
        if (e.key === 'ArrowLeft') {
            e.preventDefault();
            skip(-5);
        } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            skip(5);
        }
    }
    function fmtTime(s: number): string {
        if (!Number.isFinite(s) || s < 0) return '–:––';
        const m = Math.floor(s / 60);
        const sec = Math.floor(s % 60);
        return `${m}:${String(sec).padStart(2, '0')}`;
    }
</script>

<div class="audio-player">
    {#if elsewhere}
        <button type="button" class="ap-label ap-label-link" onclick={onShowPlaying} title={playingLabel}>
            ↩ {playingLabel}
        </button>
    {:else if label}
        <div class="ap-label">{label}</div>
    {/if}

    <div class="ap-controls">
        <button
            type="button"
            class="ap-btn"
            onclick={() => skip(-15)}
            disabled={!active}
            aria-label="Rewind 15 seconds"
            title="Rewind 15 seconds"
        >
            ↺15
        </button>
        <button
            type="button"
            class="ap-btn ap-play"
            onclick={togglePlay}
            aria-label={playing ? 'Pause' : 'Play'}
            title={playing ? 'Pause' : 'Play'}
        >
            {playing ? '❚❚' : '▶'}
        </button>
        <button
            type="button"
            class="ap-btn"
            onclick={() => skip(15)}
            disabled={!active}
            aria-label="Forward 15 seconds"
            title="Forward 15 seconds"
        >
            15↻
        </button>
        <button
            type="button"
            class="ap-btn ap-rate"
            onclick={() => setPlaybackRate(nextPlaybackRate($playbackRate))}
            aria-label="Playback speed"
            title="Playback speed"
        >
            {$playbackRate}×
        </button>
        {#if elsewhere}
            <button type="button" class="ap-btn ap-here" onclick={onPlay} title={label}>
                ▶ {label}
            </button>
        {/if}
    </div>

    <div
        class="ap-progress"
        role="slider"
        tabindex="0"
        aria-label="Seek"
        aria-valuemin="0"
        aria-valuemax={duration || 0}
        aria-valuenow={currentTime}
        onclick={seek}
        onkeydown={seekKey}
    >
        <div class="ap-fill" style={`width:${duration ? (currentTime / duration) * 100 : 0}%`}></div>
    </div>

    <div class="ap-time tabular-nums">
        {fmtTime(currentTime)} / {fmtTime(duration)}
    </div>
</div>
