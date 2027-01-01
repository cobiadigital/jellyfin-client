<script lang="ts">
  import { cast, toggleCast } from '../lib/cast.svelte';
  import { isDemo } from '../lib/session.svelte';
  import Icon from './Icon.svelte';

  let { size = 24 }: { size?: number } = $props();
</script>

{#if cast.available && !isDemo()}
  <button class="icon-btn cast" class:on={cast.connected} onclick={toggleCast} aria-label={cast.connected ? `Casting to ${cast.device}. Tap to stop` : 'Cast to a device'}>
    <Icon name={cast.connected ? 'castConnected' : 'cast'} {size} />
  </button>
{/if}

<style>
  .cast.on {
    color: var(--accent);
  }
</style>
