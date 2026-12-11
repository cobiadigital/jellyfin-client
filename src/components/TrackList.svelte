<script lang="ts">
  import type { Item } from '../lib/jellyfin';
  import { downloads, downloadSong } from '../lib/downloads.svelte';
  import { streamCache } from '../lib/streamcache.svelte';
  import { addToQueue, current, playNext, playTracks, player, ticksToSeconds } from '../lib/player.svelte';
  import { duration, artistLine } from '../lib/format';
  import { href } from '../lib/router.svelte';
  import { pushBack, remoteMenu } from '../lib/remote.svelte';
  import { swipeRight } from '../lib/swipe';
  import { showToast } from '../lib/toast.svelte';
  import Artwork from './Artwork.svelte';
  import Icon from './Icon.svelte';
  import PlaylistPicker from './PlaylistPicker.svelte';

  /** showArt: playlists/search show artwork; albums show track numbers. */
  let { tracks, showArt = false }: { tracks: Item[]; showArt?: boolean } = $props();

  let menuFor = $state<Item | null>(null);
  let pickerFor = $state<Item | null>(null);
  const multiDisc = $derived(new Set(tracks.map((t) => t.ParentIndexNumber ?? 1)).size > 1);
  const playingId = $derived(current()?.Id);

  // Back (or Escape) closes the track menu.
  $effect(() => {
    if (menuFor) return pushBack(() => (menuFor = null));
  });
</script>

<ol class="tracks">
  {#each tracks as track, i (track.PlaylistItemId ?? track.Id)}
    {#if multiDisc && !showArt && (i === 0 || tracks[i - 1].ParentIndexNumber !== track.ParentIndexNumber)}
      <li class="disc muted">Disc {track.ParentIndexNumber ?? 1}</li>
    {/if}
    <li class="row" class:now={playingId === track.Id} use:remoteMenu={() => (menuFor = track)} use:swipeRight={{ onSwipe: () => (addToQueue([track]), showToast('Added to queue')) }}>
      <span class="swipe-hint" aria-hidden="true"><Icon name="queueAdd" /></span>
      <div class="slide">
      <button class="main" onclick={() => playTracks(tracks, i)}>
        {#if showArt}
          <span class="thumb"><Artwork item={track} size={96} /></span>
        {:else}
          <span class="num muted">{track.IndexNumber ?? ''}</span>
        {/if}
        <span class="text">
          <span class="title ellipsis">{track.Name}</span>
          <span class="sub muted ellipsis">
            {#if downloads.tracks.has(track.Id)}<span class="dl" title="Downloaded"><Icon name="downloaded" size={13} /></span>{:else if streamCache.tracks.has(track.Id)}<span class="cached" title="Cached"><Icon name="cached" size={13} /></span>{/if}
            {artistLine(track)}{showArt && track.Album ? ` · ${track.Album}` : ''}
          </span>
        </span>
        <span class="dur muted">{duration(ticksToSeconds(track.RunTimeTicks))}</span>
      </button>
      <button class="icon-btn" aria-label="More options" onclick={() => (menuFor = track)}><Icon name="more" /></button>
      </div>
    </li>
  {/each}
</ol>

{#if menuFor}
  {@const t = menuFor}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="scrim" onclick={() => (menuFor = null)}>
    <div class="sheet" role="menu" tabindex="-1" onclick={(e) => e.stopPropagation()}>
      <div class="sheet-head">
        <span class="thumb"><Artwork item={t} size={96} /></span>
        <span class="text"><span class="title ellipsis">{t.Name}</span><span class="sub muted ellipsis">{artistLine(t)}</span></span>
      </div>
      <button role="menuitem" onclick={() => (playNext([t]), (menuFor = null))}><Icon name="playNext" /> Play next</button>
      <button role="menuitem" onclick={() => (addToQueue([t]), (menuFor = null))}><Icon name="queueAdd" /> Add to queue</button>
      <button role="menuitem" onclick={() => ((pickerFor = t), (menuFor = null))}><Icon name="playlistAdd" /> Add to playlist</button>
      {#if downloads.tracks.has(t.Id)}
        <button role="menuitem" disabled><Icon name="downloaded" /> Downloaded</button>
      {:else}
        <button role="menuitem" onclick={() => (downloadSong(t), (menuFor = null))}><Icon name="download" /> Download</button>
      {/if}
      {#if t.AlbumId}
        <a role="menuitem" href={href('album', t.AlbumId)} onclick={() => ((menuFor = null), (player.expanded = false))}><Icon name="album" /> Go to album</a>
      {/if}
      {#if t.ArtistItems?.[0]}
        <a role="menuitem" href={href('artist', t.ArtistItems[0].Id)} onclick={() => ((menuFor = null), (player.expanded = false))}><Icon name="artist" /> Go to artist</a>
      {/if}
    </div>
  </div>
{/if}

{#if pickerFor}
  <PlaylistPicker track={pickerFor} onclose={() => (pickerFor = null)} />
{/if}

<style>
  .tracks {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .disc {
    font-size: 0.72rem;
    font-weight: 500;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--ink-faint);
    padding: 20px 0 6px;
  }
  .row {
    position: relative;
    display: flex;
    align-items: center;
    touch-action: pan-y;
  }
  .slide {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
  }
  .swipe-hint {
    position: absolute;
    left: 0;
    top: 50%;
    margin-top: -12px;
    opacity: 0;
    color: var(--ink-muted);
    pointer-events: none;
  }
  .main {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 8px 0;
    text-align: left;
  }
  .num {
    width: 24px;
    text-align: right;
    font-variant-numeric: tabular-nums;
    flex: none;
  }
  .thumb {
    width: 44px;
    flex: none;
  }
  .text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .title {
    font-weight: 500;
  }
  .sub {
    font-size: 0.82rem;
  }
  .dur {
    font-size: 0.82rem;
    font-variant-numeric: tabular-nums;
  }
  /* The playing track: brass underline on the title, never brass text. */
  .now .title {
    text-decoration: underline 2px var(--brass);
    text-underline-offset: 5px;
  }
  .now .num {
    color: var(--ink);
  }
  .dl {
    color: var(--ink-muted);
    vertical-align: -2px;
  }
  .cached {
    vertical-align: -2px;
  }
</style>
