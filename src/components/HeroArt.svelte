<script lang="ts">
  import { imageUrl, type Item } from '../lib/jellyfin';
  import Icon from './Icon.svelte';

  /**
   * The Now Playing sleeve. On a track change the new art is loaded first, then fades in
   * over the old one (the old stays fully visible underneath, so the screen never dips
   * toward the wall). Reports the sleeve's average color for the ambient wash.
   */
  let { item, size = 800, ontint }: { item: Item; size?: number; ontint?: (color: string | null) => void } = $props();

  type Layer = { key: number; src: string | null };
  let layers = $state<Layer[]>([]);
  let n = 0;

  const ART_IN = 1400;

  // A muted sleeve (near black, near white or gray) keeps the plain wall.
  function averageTint(img: HTMLImageElement): string | null {
    try {
      const c = document.createElement('canvas');
      c.width = c.height = 16;
      const x = c.getContext('2d', { willReadFrequently: true });
      if (!x) return null;
      x.drawImage(img, 0, 0, 16, 16);
      const d = x.getImageData(0, 0, 16, 16).data;
      let r = 0, g = 0, b = 0;
      for (let k = 0; k < d.length; k += 4) {
        r += d[k];
        g += d[k + 1];
        b += d[k + 2];
      }
      const px = d.length / 4;
      r /= px;
      g /= px;
      b /= px;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const l = (mx + mn) / 510;
      const den = 255 - Math.abs(mx + mn - 255);
      const s = mx === mn || den === 0 ? 0 : (mx - mn) / den;
      if (l < 0.12 || l > 0.88 || s < 0.22) return null;
      return `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)})`;
    } catch {
      return null; // tainted canvas (no CORS on the image): skip the tint
    }
  }

  $effect(() => {
    const src = imageUrl(item, size);
    if (layers.length && layers[layers.length - 1].src === src) return;
    const key = ++n;
    const add = (tint: string | null) => {
      if (key !== n) return; // a newer track arrived while this one loaded
      layers = [...layers, { key, src }];
      ontint?.(tint);
      // Once the new art is fully in, drop the ones underneath.
      setTimeout(() => {
        if (key === n) layers = layers.filter((l) => l.key === key);
      }, ART_IN + 100);
    };
    if (!src) return add(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => add(averageTint(img));
    img.onerror = () => add(null);
    img.src = src;
  });
</script>

<div class="hero">
  {#each layers as layer, i (layer.key)}
    <div class="layer" class:first={i === 0 && layers.length === 1 && layer.key === 1}>
      {#if layer.src}
        <img src={layer.src} alt="" crossorigin="anonymous" />
      {:else}
        <span class="fallback"><Icon name="album" size={64} /></span>
      {/if}
    </div>
  {/each}
</div>

<style>
  .hero {
    position: relative;
    aspect-ratio: 1;
    border-radius: var(--radius-art);
    background: var(--raised);
    box-shadow: var(--shadow-art);
    overflow: hidden;
  }
  /* The 1px edge over the art, so near-black or near-white sleeves keep their shape. */
  .hero::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    box-shadow: inset 0 0 0 1px var(--edge);
    pointer-events: none;
    z-index: 5;
  }
  .layer {
    position: absolute;
    inset: 0;
    background: var(--raised);
    animation: art-in var(--dur-art-in) var(--ease-gallery) both;
  }
  .layer.first {
    animation-duration: 600ms;
  }
  @keyframes art-in {
    from {
      opacity: 0;
    }
  }
  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  .fallback {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    color: var(--ink-faint);
  }
</style>
