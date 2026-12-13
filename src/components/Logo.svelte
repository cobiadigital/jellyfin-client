<script lang="ts">
  /** The Isurus mark: a mako fin cutting through a wave. Fin in ink, wave in brass. */
  let { size = 72 }: { size?: number } = $props();
</script>

<svg viewBox="0 -4 120 120" width={size} height={size} aria-hidden="true">
  <g fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="6">
    <path class="fin" d="M24 80C42 62 56 36 80 14C74 38 77 62 96 80Z" />
    <path class="wave" d="M12 94q12 -8 24 0t24 0t24 0t24 0" />
  </g>
  <path class="core" d="M50 68C58 58 64 48 72 38C70 50 72 60 80 68Z" stroke-width="4" stroke-linejoin="round" />
</svg>

<style>
  .fin {
    stroke: var(--ink);
  }
  .core {
    fill: var(--ink);
    stroke: var(--ink);
  }
  .wave {
    stroke: var(--brass);
  }
</style>
