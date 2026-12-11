<script lang="ts">
  import { toast } from '../lib/toast.svelte';
</script>

{#if toast.message}
  <div class="toast" class:error={toast.error} role="status" aria-live="polite">{toast.message}</div>
{/if}

<style>
  .toast {
    position: fixed;
    left: 16px;
    right: 16px;
    bottom: calc(var(--nav-h) + var(--mini-h) + var(--safe-b) + 16px);
    max-width: 480px;
    margin: 0 auto;
    z-index: 60;
    padding: 12px 16px;
    border-radius: var(--radius-card);
    background: var(--ink);
    color: var(--ground);
    font-weight: 500;
    font-size: 0.9rem;
    box-shadow: 0 12px 32px -12px rgb(0 0 0 / 0.6);
  }
  .toast.error {
    background: var(--raised);
    color: var(--danger);
    border: 1px solid var(--danger);
  }
</style>
