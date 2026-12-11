<script lang="ts">
  import type { Item } from '../lib/jellyfin';
  import { downloads } from '../lib/downloads.svelte';
  import { href } from '../lib/router.svelte';
  import { openAlbumMenu, remoteMenu } from '../lib/remote.svelte';
  import Artwork from './Artwork.svelte';
  import Icon from './Icon.svelte';

  let { item }: { item: Item } = $props();

  const kind = $derived(
    item.Type === 'MusicArtist' ? 'artist' : item.Type === 'Playlist' ? 'playlist' : item.Type === 'MusicGenre' ? 'genre' : 'album',
  );
  const subtitle = $derived(
    kind === 'album' ? [item.AlbumArtist, item.ProductionYear].filter(Boolean).join(' · ') : kind === 'playlist' && item.ChildCount ? `${item.ChildCount} tracks` : '',
  );
</script>

<a class="card" href={href(kind, item.Id)} use:remoteMenu={() => (kind === 'album' || kind === 'playlist') && openAlbumMenu(item)}>
  <Artwork {item} round={kind === 'artist'} fallback={kind === 'artist' ? 'artist' : kind === 'playlist' ? 'playlist' : kind === 'genre' ? 'genre' : 'album'} />
  <div class="name ellipsis">
    {#if downloads.collections.has(item.Id)}<span class="dl"><Icon name="downloaded" size={14} /></span>{/if}
    {item.Name}
  </div>
  {#if subtitle}<div class="sub muted ellipsis">{subtitle}</div>{/if}
</a>

<style>
  .card {
    display: block;
    min-width: 0;
  }
  /* Hung, not displayed: square corners and a soft shadow straight down. */
  .card :global(.art:not(.round)) {
    box-shadow: 0 14px 28px -16px rgb(0 0 0 / 0.55);
  }
  .name {
    margin-top: 10px;
    font-family: var(--font-serif);
    font-size: 1.02rem;
    line-height: 1.3;
  }
  .sub {
    margin-top: 1px;
    font-size: 0.78rem;
  }
  .dl {
    color: var(--ink-muted);
    vertical-align: -2px;
  }
</style>
