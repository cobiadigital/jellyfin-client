<script lang="ts">
  import { imageUrl, type Item } from '../lib/jellyfin';
  import Icon, { type IconName } from './Icon.svelte';

  let { item, size = 300, round = false, fallback = 'album' }: { item: Item | undefined; size?: number; round?: boolean; fallback?: IconName } = $props();

  const src = $derived(imageUrl(item, size));
  let failed = $state(false);
  let loaded = $state(false);
  $effect(() => {
    src;
    failed = false;
    loaded = false;
  });
</script>

<div class="art" class:round>
  {#if src && !failed}
    <!-- crossorigin lets the service worker cache a readable (non-opaque) copy -->
    <img {src} alt="" loading="lazy" decoding="async" crossorigin="anonymous" class:loaded onload={() => (loaded = true)} onerror={() => (failed = true)} />
  {:else}
    <span class="fallback"><Icon name={fallback} size={40} /></span>
  {/if}
</div>

<style>
  .art {
    position: relative;
    aspect-ratio: 1;
    width: 100%;
    border-radius: var(--radius-art);
    overflow: hidden;
    background: var(--raised);
  }
  /* A 1px inner edge over every piece of art, so near-black or near-white sleeves
     never dissolve into the wall. */
  .art::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    box-shadow: inset 0 0 0 1px var(--edge);
    pointer-events: none;
  }
  .round {
    border-radius: 50%;
  }
  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
    opacity: 0;
    transition: opacity 600ms var(--ease-gallery);
  }
  img.loaded {
    opacity: 1;
  }
  .fallback {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    color: var(--ink-faint);
  }
</style>
