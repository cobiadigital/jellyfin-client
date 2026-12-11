<script lang="ts">
  /** The Isurus mark: a tilted jellyfish bell over four notes. Bell in ink, notes in brass. */
  let { size = 72 }: { size?: number } = $props();
</script>

<svg viewBox="0 0 120 120" width={size} height={size} aria-hidden="true">
  <g fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="6">
    <path class="bell" d="M52.87 26.05L24.11 74.67Q18 85 29.64 82.08L90.36 66.92Q102 64 94.28 54.81L69 24.72Q60 14 52.87 26.05Z" />
    <path class="notes" d="M30 89V104M60 81.5V99M75 77.75V104M90 74V89" />
  </g>
  <polygon class="core" points="60,39 44,66 76,58" stroke-width="8" stroke-linejoin="round" />
  <g class="dots">
    <circle cx="30" cy="104" r="5.5" />
    <circle cx="60" cy="99" r="4" />
    <circle cx="75" cy="104" r="4" />
    <circle cx="90" cy="89" r="7.5" />
  </g>
</svg>

<style>
  .bell {
    stroke: var(--ink);
  }
  .core {
    fill: var(--ink);
    stroke: var(--ink);
  }
  .notes {
    stroke: var(--brass);
  }
  .dots {
    fill: var(--brass);
  }
</style>
