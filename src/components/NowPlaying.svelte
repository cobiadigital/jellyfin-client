<script lang="ts">
  import { onMount, type Component } from 'svelte';
  import { pushBack } from '../lib/remote.svelte';
  import { clearQueue, current, cycleRepeat, jumpTo, move, next, player, previous, removeAt, seek, toggle, toggleShuffle } from '../lib/player.svelte';
  import { artistLine, duration } from '../lib/format';
  import { href } from '../lib/router.svelte';
  import { saveSettings, settings } from '../lib/session.svelte';
  import { isTV } from '../lib/tv';
  import { fade } from 'svelte/transition';
  import Artwork from './Artwork.svelte';
  import HeroArt from './HeroArt.svelte';
  import Icon from './Icon.svelte';
  import CastButton from './CastButton.svelte';
  import { cast } from '../lib/cast.svelte';

  const track = $derived(current());
  let showQueue = $state(false);
  // While dragging the slider, show the drag position instead of the live time.
  let scrub = $state<number | null>(null);
  const shownTime = $derived(scrub ?? player.time);
  const pct = $derived(player.duration ? Math.min(100, (shownTime / player.duration) * 100) : 0);

  // Ambient wash: a faint tint of the sleeve on the wall, drifting slowly to each new color.
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let tint = $state<string | null>(null);
  let lastTint = $state('transparent');
  $effect(() => {
    if (tint) lastTint = tint;
  });

  // Swiping the artwork cycles artwork → spectrum → scope; double-tap a visualizer for
  // full screen. The last view is remembered. Nothing visualizer-related loads while the
  // setting is off or the artwork is showing.
  type View = 'art' | 'spectrum' | 'scope';
  const view = $derived<View>(settings.visualizer ? settings.nowPlayingView : 'art');
  let full = $state(false);
  let Visualizer = $state<Component<{ mode: 'spectrum' | 'scope' }> | null>(null);
  const views = $derived<View[]>(full ? ['spectrum', 'scope'] : ['art', 'spectrum', 'scope']);

  $effect(() => {
    if (view !== 'art' && !Visualizer) import('./Visualizer.svelte').then((m) => (Visualizer = m.default));
  });

  function step(dir: number) {
    const i = views.indexOf(view);
    settings.nowPlayingView = views[(i + dir + views.length) % views.length];
    saveSettings();
  }

  function setFull(on: boolean) {
    full = on;
    if (on) document.documentElement.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }

  let swipe: { x: number; y: number } | null = null;
  let lastTap = 0;

  function onpointerup(e: PointerEvent) {
    if (!swipe || !settings.visualizer) return;
    const dx = e.clientX - swipe.x;
    const dy = e.clientY - swipe.y;
    swipe = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      step(dx < 0 ? 1 : -1);
      lastTap = 0;
    } else if (view !== 'art' && Math.abs(dx) < 12 && Math.abs(dy) < 12) {
      if (e.timeStamp - lastTap < 350) {
        setFull(!full);
        lastTap = 0;
      } else lastTap = e.timeStamp;
    }
  }

  function onkeydown(e: KeyboardEvent) {
    if (!isTV && settings.visualizer && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !(e.target instanceof HTMLInputElement)) {
      step(e.key === 'ArrowRight' ? 1 : -1);
    }
  }

  // TV: the stage takes D-pad focus; left/right cycles the view, OK toggles full screen on a
  // visualizer (up/down still move focus).
  function onstagekey(e: KeyboardEvent) {
    if (!isTV || !settings.visualizer) return;
    if (e.key === 'Enter' || e.key === ' ') {
      if (view !== 'art') setFull(!full);
    } else if (e.key === 'ArrowRight') step(1);
    else if (e.key === 'ArrowLeft') step(-1);
    else return;
    e.preventDefault();
  }

  // Back / Escape: leave visualizer full screen, then the queue, then Now Playing itself.
  onMount(() =>
    pushBack(() => {
      if (full) setFull(false);
      else if (showQueue) showQueue = false;
      else close();
    }),
  );

  function close() {
    setFull(false);
    player.expanded = false;
    showQueue = false;
  }
</script>

<svelte:window {onkeydown} />
<svelte:document onfullscreenchange={() => !document.fullscreenElement && (full = false)} />

{#if track}
  <div class="np" role="dialog" aria-label="Now playing" transition:fade={{ duration: 240 }}>
    <div class="wash" style:background-color={lastTint} style:opacity={tint && !showQueue ? 'var(--wash-opacity)' : 0} aria-hidden="true"></div>
    <header>
      <button class="icon-btn" onclick={close} aria-label="Close"><Icon name="down" size={30} /></button>
      <span class="from label ellipsis">{cast.connected ? `Casting to ${cast.device}` : `Now playing${player.offlineSource ? '  ·  Downloaded' : ''}`}</span>
      <CastButton />
      <button class="icon-btn" class:on={showQueue} onclick={() => (showQueue = !showQueue)} aria-label="Queue"><Icon name="queue" /></button>
    </header>

    {#if showQueue}
      <div class="queue">
        <div class="queue-head">
          <h2 class="label">Queue</h2>
          <button class="btn" onclick={clearQueue}>Clear</button>
        </div>
        <ol>
          {#each player.queue as t, i (i + ':' + t.Id)}
            <li class:now={i === player.index} class:past={i < player.index}>
              <button class="q-main" onclick={() => jumpTo(i)}>
                <span class="q-thumb"><Artwork item={t} size={96} /></span>
                <span class="q-text"><span class="ellipsis">{t.Name}</span><span class="muted ellipsis small">{artistLine(t)}</span></span>
              </button>
              <button class="icon-btn" aria-label="Move up" disabled={i === 0} onclick={() => move(i, i - 1)}><Icon name="up" size={20} /></button>
              <button class="icon-btn" aria-label="Remove" onclick={() => removeAt(i)}><Icon name="close" size={20} /></button>
            </li>
          {/each}
        </ol>
      </div>
    {:else}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
      <div
        class="stage"
        role="group"
        aria-roledescription="carousel"
        aria-label="Artwork and visualizer. Swipe or use arrow keys to switch."
        class:swipeable={settings.visualizer}
        class:full
        tabindex={isTV && settings.visualizer ? 0 : undefined}
        onkeydown={onstagekey}
        onpointerdown={(e) => (swipe = { x: e.clientX, y: e.clientY })}
        {onpointerup}
        onpointercancel={() => (swipe = null)}
      >
        {#if settings.visualizer && view !== 'art'}
          <div class="vis">{#if Visualizer}<Visualizer mode={view} />{/if}</div>
          {#if full}<button class="icon-btn exit" onclick={() => setFull(false)} aria-label="Exit full screen"><Icon name="close" /></button>{/if}
        {:else}
          <HeroArt item={track} size={800} ontint={(c) => (tint = c)} />
        {/if}
        {#if settings.visualizer && !full}
          <div class="dots" aria-hidden="true">
            {#each ['art', 'spectrum', 'scope'] as v (v)}<span class:on={view === v}></span>{/each}
          </div>
        {/if}
      </div>
      {#key track.Id}
        <div class="meta" in:fade={{ delay: reduced ? 0 : 400, duration: reduced ? 200 : 900 }}>
          <div class="title ellipsis">{track.Name}</div>
          <div class="artist ellipsis">
            {#if track.ArtistItems?.[0]}<a href={href('artist', track.ArtistItems[0].Id)} onclick={close}>{artistLine(track)}</a>{:else}{artistLine(track)}{/if}
          </div>
          {#if track.Album}
            <div class="album ellipsis">
              {#if track.AlbumId}<a href={href('album', track.AlbumId)} onclick={close}>{track.Album}</a>{:else}{track.Album}{/if}{#if track.ProductionYear}&nbsp; · &nbsp;{track.ProductionYear}{/if}
            </div>
          {/if}
          {#if player.error}<div class="error small">{player.error}</div>{/if}
        </div>
      {/key}
    {/if}

    <div class="seek">
      <input
        type="range"
        min="0"
        max={player.duration || 1}
        step="0.5"
        value={shownTime}
        style:--p="{pct}%"
        oninput={(e) => (scrub = +e.currentTarget.value)}
        onchange={(e) => {
          seek(+e.currentTarget.value);
          scrub = null;
        }}
        aria-label="Seek"
      />
      <div class="times"><span>{duration(shownTime)}</span><span>{duration(player.duration)}</span></div>
    </div>

    <div class="controls">
      <button class="icon-btn" class:on={player.shuffle} onclick={toggleShuffle} aria-label="Shuffle"><Icon name="shuffle" /></button>
      <button class="icon-btn" onclick={previous} aria-label="Previous"><Icon name="prev" size={36} /></button>
      <button class="play" onclick={toggle} aria-label={player.playing ? 'Pause' : 'Play'}>
        {#if player.loading && !player.playing}<span class="spinner"></span>{:else}<Icon name={player.playing ? 'pause' : 'play'} size={40} />{/if}
      </button>
      <button class="icon-btn" onclick={() => next()} aria-label="Next"><Icon name="next" size={36} /></button>
      <button class="icon-btn" class:on={player.repeat !== 'off'} onclick={cycleRepeat} aria-label="Repeat: {player.repeat}">
        <Icon name={player.repeat === 'one' ? 'repeatOne' : 'repeat'} />
      </button>
    </div>
  </div>
{/if}

<style>
  .np {
    position: fixed;
    inset: 0;
    z-index: 40;
    background: var(--ground);
    overflow: hidden;
    display: flex;
    flex-direction: column;
    padding: calc(var(--safe-t) + 8px) 20px calc(var(--safe-b) + 20px);
    max-width: 560px;
    margin: 0 auto;
  }
  @media (min-width: 560px) {
    .np {
      max-width: none;
      padding-left: calc(50vw - 260px);
      padding-right: calc(50vw - 260px);
    }
  }
  /* Phone landscape: artwork on the left, track info and controls on the right. */
  @media (orientation: landscape) and (max-height: 500px) {
    .np {
      display: grid;
      grid-template-columns: minmax(0, 45%) minmax(0, 1fr);
      grid-template-rows: auto 1fr auto auto auto;
      grid-template-areas: 'header header' 'stage .' 'stage meta' 'stage seek' 'stage controls';
      column-gap: 24px;
      padding-left: max(20px, env(safe-area-inset-left));
      padding-right: max(20px, env(safe-area-inset-right));
    }
    header {
      grid-area: header;
    }
    .stage,
    .queue {
      grid-area: stage;
      padding: 8px 0 16px;
    }
    .meta {
      grid-area: meta;
    }
    .seek {
      grid-area: seek;
    }
    .controls {
      grid-area: controls;
    }
  }
  /* The wall tint: a soft pool of the sleeve's color behind the art. */
  .wash {
    position: absolute;
    inset: -10%;
    z-index: -1;
    pointer-events: none;
    -webkit-mask-image: radial-gradient(ellipse 70% 55% at 50% 38%, #000 0%, transparent 100%);
    mask-image: radial-gradient(ellipse 70% 55% at 50% 38%, #000 0%, transparent 100%);
    transition:
      opacity var(--dur-wash) var(--ease-gallery),
      background-color var(--dur-wash) var(--ease-gallery);
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .from {
    flex: 1;
    text-align: center;
  }
  /* Fills the space left over by the title and controls; the artwork is the largest
     square that fits in it (container units), so it never overlaps them. */
  .stage {
    position: relative;
    flex: 1;
    min-height: 0;
    container-type: size;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px 0;
  }
  .stage :global(.hero) {
    flex: none;
    width: min(100cqw, 100cqh);
  }
  .swipeable {
    /* we handle horizontal swipes; also disables double-tap zoom */
    touch-action: pan-y;
    user-select: none;
    -webkit-user-select: none;
  }
  .vis {
    position: absolute;
    inset: 16px 0;
  }
  .stage.full {
    position: fixed;
    inset: 0;
    z-index: 10;
    padding: 0;
    background: #000;
  }
  .stage.full .vis {
    inset: var(--safe-t) 0 var(--safe-b);
  }
  .stage.full .vis :global(canvas) {
    border-radius: 0;
  }
  .exit {
    position: absolute;
    top: calc(var(--safe-t) + 8px);
    right: 8px;
    color: var(--ink);
    opacity: 0.6;
  }
  .dots {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 2px;
    display: flex;
    justify-content: center;
    gap: 6px;
  }
  .dots span {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--ink-faint);
    opacity: 0.5;
  }
  .dots span.on {
    background: var(--brass);
    opacity: 1;
  }
  .meta {
    padding: 12px 0 4px;
  }
  .title {
    font-family: var(--font-serif);
    font-size: 1.85rem;
    line-height: 1.15;
    font-weight: 400;
    letter-spacing: -0.01em;
  }
  .artist {
    margin-top: 2px;
    font-family: var(--font-serif);
    font-style: italic;
    font-size: 1.2rem;
    line-height: 1.35;
    color: var(--ink-muted);
  }
  .album {
    margin-top: 6px;
    font-size: 0.85rem;
    color: var(--ink-muted);
  }
  .small {
    font-size: 0.8rem;
  }
  .seek {
    padding-top: 12px;
  }
  /* Progress: a 2px hairline track with a brass fill; the thumb is a small ink dot. */
  .seek input {
    -webkit-appearance: none;
    appearance: none;
    display: block;
    width: 100%;
    height: 32px;
    padding: 0;
    border: 0;
    background: none;
    outline: none;
    cursor: pointer;
  }
  .seek input::-webkit-slider-runnable-track {
    height: 2px;
    background: linear-gradient(to right, var(--brass) var(--p, 0%), var(--hairline) var(--p, 0%));
  }
  .seek input::-moz-range-track {
    height: 2px;
    background: var(--hairline);
  }
  .seek input::-moz-range-progress {
    height: 2px;
    background: var(--brass);
  }
  .seek input::-webkit-slider-thumb {
    -webkit-appearance: none;
    width: 12px;
    height: 12px;
    margin-top: -5px;
    border-radius: 50%;
    background: var(--ink);
    border: 0;
  }
  .seek input::-moz-range-thumb {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--ink);
    border: 0;
  }
  .seek input:focus-visible::-webkit-slider-thumb {
    box-shadow: 0 0 0 4px color-mix(in srgb, var(--brass) 40%, transparent);
  }
  .times {
    display: flex;
    justify-content: space-between;
    margin-top: -4px;
    font-size: 0.78rem;
    color: var(--ink-faint);
    font-variant-numeric: tabular-nums;
  }
  .controls {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-top: 12px;
  }
  .play {
    width: 72px;
    height: 72px;
    border-radius: 50%;
    background: var(--ink);
    color: var(--ground);
    display: grid;
    place-items: center;
  }
  .queue {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    margin: 8px -8px;
  }
  .queue-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 8px;
  }
  .queue h2 {
    margin: 12px 0;
  }
  .queue ol {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .queue li {
    display: flex;
    align-items: center;
    padding: 0 0 0 8px;
  }
  .queue li.past {
    opacity: 0.5;
  }
  .queue li.now .q-text > :first-child {
    text-decoration: underline 2px var(--brass);
    text-underline-offset: 5px;
  }
  .q-text > :first-child {
    font-family: var(--font-serif);
    font-size: 1.05rem;
  }
  .q-main {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 0;
    text-align: left;
  }
  .q-thumb {
    width: 40px;
    flex: none;
  }
  .q-text {
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .icon-btn:disabled {
    opacity: 0.3;
  }

  /* TV: the hero layout. Art on the left at 73% of the screen height, a quiet caption
     column to its right; the label aligns with the art's top, everything else its bottom. */
  :global(html[data-tv]) .np {
    --art: 73vh;
    max-width: none;
    display: grid;
    grid-template-columns: var(--art) minmax(0, 600px);
    grid-template-rows: auto 1fr auto auto auto;
    grid-template-areas: 'stage header' 'stage .' 'stage meta' 'stage seek' 'stage controls';
    column-gap: 7.5vw;
    align-content: center;
    padding: calc((100vh - var(--art)) / 2) 5vw calc((100vh - var(--art)) / 2) 10vw;
  }
  :global(html[data-tv]) .np > header {
    grid-area: header;
    align-self: start;
  }
  :global(html[data-tv]) .from {
    text-align: left;
    font-size: 1.1rem;
  }
  :global(html[data-tv]) .np > header .icon-btn:first-child {
    order: 2;
  }
  :global(html[data-tv]) .stage,
  :global(html[data-tv]) .queue {
    grid-area: stage;
    width: var(--art);
    height: var(--art);
    padding: 0;
    margin: 0;
  }
  :global(html[data-tv]) .meta {
    grid-area: meta;
  }
  :global(html[data-tv]) .seek {
    grid-area: seek;
  }
  :global(html[data-tv]) .controls {
    grid-area: controls;
    justify-content: flex-start;
    gap: 16px;
    padding-top: 24px;
  }
  :global(html[data-tv]) .title {
    font-size: 3.3vw;
  }
  :global(html[data-tv]) .artist {
    font-size: 1.9vw;
  }
  :global(html[data-tv]) .album,
  :global(html[data-tv]) .times {
    font-size: 1.35vw;
  }
  :global(html[data-tv]) .wash {
    -webkit-mask-image: radial-gradient(ellipse 60% 70% at 30% 50%, #000 0%, transparent 100%);
    mask-image: radial-gradient(ellipse 60% 70% at 30% 50%, #000 0%, transparent 100%);
  }
</style>
