<script lang="ts">
  import { resolve } from "$app/paths";
  import AdminFormGrid from "$lib/components/AdminFormGrid.svelte";
  import AdminNav from "$lib/components/AdminNav.svelte";
  import { formatTimestampToMinute } from "$lib/date-time";
  import type { PageData, ActionData } from "./$types";

  let { data, form }: { data: PageData; form: ActionData } = $props();
  const m = $derived(data.messages);
</script>

<svelte:head>
  <title>{m.importSources} - {m.appName}</title>
</svelte:head>

<main class="page admin-layout">
  <AdminNav messages={m} current="importSources" />
  <section class="panel admin-main">
    <h1>{m.importSources}</h1>
    <p class="page-description">{m.importSourcesPageDescription}</p>
    {#if form?.message}<p class="action-message">{form.message}</p>{/if}

    <AdminFormGrid action="?/create" submitLabel={m.create}>
      <label class="field"
        ><span>{m.name}</span><input name="name" required /></label
      >
      <label class="field wide"
        ><span>{m.description}</span><textarea name="description"
        ></textarea></label
      >
    </AdminFormGrid>

    <div class="source-list" role="list" aria-label={m.importSources}>
      {#each data.sources as source (source.id)}
        <article class="source-card" role="listitem">
          <div class="source-card-main">
            <h2>{source.name}</h2>
            <p>{source.description}</p>
          </div>
          <div class="source-card-meta">
            <span>{m.updatedAt}: {formatTimestampToMinute(source.updatedAt)}</span>
            <a
              class="button"
              href={resolve("/admin/import-sources/[importSourceId]", {
                importSourceId: source.id,
              })}>{m.open}</a
            >
          </div>
        </article>
      {:else}
        <p class="empty-state">{m.noImportSource}</p>
      {/each}
    </div>
  </section>
</main>

<style>
  .admin-layout {
    display: grid;
    grid-template-columns: 220px minmax(0, 1fr);
    gap: 18px;
  }
  .admin-main {
    padding: 16px;
  }
  .admin-main {
    min-width: 0;
  }
  .action-message {
    margin: 0 0 14px;
    color: #0f766e;
  }
  .source-list {
    display: grid;
    gap: 12px;
  }
  .source-card {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 14px;
    align-items: center;
    border: 1px solid #d7dee8;
    border-radius: 8px;
    background: #ffffff;
    padding: 14px;
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
  }
  .source-card-main {
    display: grid;
    min-width: 0;
    gap: 5px;
  }
  .source-card h2 {
    margin: 0;
    font-size: 1rem;
    line-height: 1.3;
    color: #0f172a;
  }
  .source-card p {
    margin: 0;
    color: #475569;
    line-height: 1.5;
    overflow-wrap: anywhere;
  }
  .source-card-meta {
    display: grid;
    justify-items: end;
    gap: 8px;
    color: #64748b;
    font-size: 0.82rem;
    white-space: nowrap;
  }
  .empty-state {
    margin: 0;
    border: 1px dashed #cbd5e1;
    border-radius: 8px;
    padding: 20px;
    color: #64748b;
  }
  @media (max-width: 860px) {
    .admin-layout,
    .source-card {
      grid-template-columns: 1fr;
    }
    .source-card-meta {
      justify-items: start;
      white-space: normal;
    }
  }
</style>
