<script lang="ts">
  import { resolve } from "$app/paths";
  import { rememberRecentDocument } from "$lib/recent-documents";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
  const m = $derived(data.messages);
  $effect(() => rememberRecentDocument(data.document.folderName));
</script>

<svelte:head>
  <title>{data.document.title} - {m.appName}</title>
</svelte:head>

<main class="page">
  <header class="document-header">
    <div>
      <h1>{data.document.title}</h1>
      <p>{data.document.creator} {data.document.repository}</p>
    </div>
    <span>{data.document.pageCount} {m.pageCountUnit}</span>
  </header>
  <section class="page-grid" aria-label={m.pageList}>
    {#each data.pages as page (page.id)}
      <a
        class="panel page-card"
        href={resolve("/documents/[documentFolder]/[pageFileName]", {
          documentFolder: data.document.folderName,
          pageFileName: page.fileName,
        })}
      >
        <div class="page-preview">
          <img src={page.imageUrl} alt="" loading="lazy" />
        </div>
        <div class="page-meta">
          <strong>{m.page} {page.pageOrder}</strong>
          <span>{page.fileName}</span>
        </div>
      </a>
    {/each}
  </section>
</main>

<style>
  .document-header {
    display: flex;
    align-items: end;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 16px;
  }
  .document-header h1,
  .document-header p {
    margin: 0;
  }
  .document-header p,
  .document-header span {
    color: #64748b;
  }
  .page-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: 14px;
  }
  .page-card {
    display: grid;
    gap: 0;
    padding: 0;
    min-width: 0;
    overflow: clip;
    text-decoration: none;
  }
  .page-preview {
    display: grid;
    place-items: center;
    aspect-ratio: 4 / 3;
    overflow: hidden;
    background: #f8fafc;
  }
  .page-preview img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    background: #ffffff;
  }
  .page-meta {
    display: grid;
    gap: 3px;
    min-width: 0;
    padding: 10px;
  }
  .page-meta span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: #64748b;
  }
  @media (max-width: 720px) {
    .document-header {
      display: grid;
      align-items: start;
    }
  }
</style>
