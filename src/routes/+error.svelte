<script lang="ts">
  import { page } from "$app/state";
</script>

<svelte:head>
  <title>{page.status} - Hanshiru</title>
</svelte:head>

<main class="error-page">
  <div class="error-content">
    <h1>{page.status}</h1>
    <p>{page.error?.message}</p>
  </div>
</main>

<style>
  :global(body:has(.error-page)) {
    display: flex;
    flex-direction: column;
    min-height: 100dvh;
    margin: 0;
  }

  .error-page {
    display: grid;
    flex: 1;
    place-items: center;
    box-sizing: border-box;
    padding: clamp(24px, 6vw, 64px);
    text-align: center;
  }

  .error-content {
    width: 100%;
    max-width: 48rem;
    overflow-wrap: anywhere;
  }

  h1 {
    margin: 0;
    font-size: clamp(5rem, 12vw, 9rem);
    font-weight: 700;
    line-height: 1;
    letter-spacing: -0.04em;
  }

  p {
    margin: 1rem 0 0;
    color: #475569;
    font-size: clamp(1.25rem, 3vw, 2rem);
    line-height: 1.5;
  }
</style>
