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
  <title>{data.source.name} - {m.importSources} - {m.appName}</title>
</svelte:head>

<main class="page admin-layout">
  <AdminNav messages={m} current="importSources" />
  <section class="panel admin-main">
    <div class="page-heading">
      <div class="heading-title">
        <a href={resolve("/admin/import-sources")}>{m.importSources}</a>
        <h1 title={data.source.name}>{data.source.name}</h1>
        <p class="page-description">{m.importSourceDetailDescription}</p>
      </div>
      <dl class="source-meta">
        <div>
          <dt>{m.importedSnapshotCount}</dt>
          <dd>{data.summary.snapshotCount}</dd>
        </div>
        <div>
          <dt>{m.documents}</dt>
          <dd>{data.summary.documentCount}</dd>
        </div>
        <div>
          <dt>{m.latestImport}</dt>
          <dd>{formatTimestampToMinute(data.summary.latestImportedAt)}</dd>
        </div>
      </dl>
    </div>

    {#if form?.message}<p class="action-message">{form.message}</p>{/if}

    <section class="detail-section">
      <h2>{m.importSource}</h2>
      <p class="section-description">{m.importSourceSectionDescription}</p>
      <AdminFormGrid action="?/update" submitLabel={m.save}>
        <label class="field"
          ><span>{m.name}</span><input
            name="name"
            value={data.source.name}
            required
          /></label
        >
        <label class="field wide"
          ><span>{m.description}</span><textarea name="description"
            >{data.source.description}</textarea
          ></label
        >
      </AdminFormGrid>
    </section>

    <section class="detail-section">
      <h2>{m.importSnapshotDirectory}</h2>
      <p class="section-description">
        {m.importSnapshotDirectorySectionDescription}
      </p>
      <AdminFormGrid
        action="?/importDirectory"
        submitLabel={m.importSnapshotsFromDirectory}
      >
        <label class="field"
          ><span>{m.parserType}</span><select name="parserType" required
            ><option value="box_json">box_json</option><option
              value="azure_layout">azure_layout</option
            ><option value="saved_payload">saved_payload</option></select
          ></label
        >
        <label class="field"
          ><span>{m.importSnapshotDirectoryPath}</span><input
            name="directoryPath"
            placeholder="data/datasets/previous-saved-annotations"
            required
          /></label
        >
      </AdminFormGrid>
    </section>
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
  .page-heading {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
    align-items: start;
    margin-bottom: 18px;
  }
  .heading-title {
    min-width: 0;
  }
  .page-heading h1 {
    margin: 6px 0 0;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .source-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 18px;
    margin: 0;
    color: #64748b;
    font-size: 0.86rem;
    line-height: 1.4;
  }
  .source-meta div {
    display: inline-flex;
    min-width: 0;
    gap: 5px;
    align-items: baseline;
  }
  .source-meta dt {
    margin: 0;
    font-weight: 600;
  }
  .source-meta dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .action-message {
    margin: 0 0 14px;
    color: #0f766e;
  }
  .detail-section {
    display: grid;
    gap: 10px;
    margin-top: 18px;
  }
  .detail-section h2 {
    margin: 0;
    color: #0f172a;
    font-size: 1rem;
  }
  @media (max-width: 860px) {
    .admin-layout,
    .page-heading {
      grid-template-columns: 1fr;
    }
  }
</style>
