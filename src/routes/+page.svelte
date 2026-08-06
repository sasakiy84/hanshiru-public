<script lang="ts">
  import { resolve } from "$app/paths";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
  const m = $derived(data.messages);
  let query = $state("");
  const queryTerms = $derived(
    query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter((term: string) => term !== ""),
  );
  const filteredDocuments = $derived(
    data.documents.filter((document) => {
      if (queryTerms.length === 0) return true;
      const haystack = [
        document.title,
        document.folderName,
        document.creator,
        document.repository,
        document.collectionName,
        document.documentType,
      ]
        .join(" ")
        .toLowerCase();
      return queryTerms.every((term: string) => haystack.includes(term));
    }),
  );
</script>

<svelte:head>
  <title>{m.documents} - {m.appName}</title>
</svelte:head>

<main class="page">
  <div class="page-heading">
    <h1>{m.documents}</h1>
    <label class="search-field">
      <span>{m.search}</span>
      <input bind:value={query} type="search" autocomplete="off" />
    </label>
  </div>
  <section class="document-grid" aria-label={m.documents}>
    {#each filteredDocuments as document (document.id)}
      <a
        class="document-card panel"
        href={resolve("/documents/[documentFolder]", {
          documentFolder: document.folderName,
        })}
      >
        <div class="document-preview">
          {#if document.firstPageImageUrl !== null}
            <img src={document.firstPageImageUrl} alt="" loading="lazy" />
          {:else}
            <span>{document.firstPageFileName ?? document.folderName}</span>
          {/if}
        </div>
        <div class="document-meta">
          <strong>{document.title}</strong>
          <span>{document.folderName}</span>
          <small>{document.pageCount} {m.pageCountUnit}</small>
        </div>
      </a>
    {:else}
      <p>{m.noDocuments}</p>
    {/each}
  </section>
</main>

<style>
  .page-heading {
    display: flex;
    align-items: end;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 16px;
  }
  .page-heading h1 {
    margin: 0;
  }
  .search-field {
    display: grid;
    min-width: min(320px, 100%);
    gap: 6px;
  }
  .search-field span {
    font-size: 0.9rem;
    color: #475569;
  }
  .search-field input {
    box-sizing: border-box;
    width: 100%;
    border: 1px solid #aab4c2;
    border-radius: 6px;
    padding: 8px 10px;
    background: #ffffff;
  }
  .document-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
    gap: 14px;
  }
  .document-card {
    display: grid;
    grid-template-rows: auto 1fr;
    gap: 0;
    padding: 0;
    text-decoration: none;
    min-width: 0;
    overflow: clip;
  }
  .document-preview {
    display: grid;
    place-items: center;
    aspect-ratio: 4 / 3;
    overflow: hidden;
    background: #f8fafc;
    color: #64748b;
  }
  .document-preview img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    background: #ffffff;
  }
  .document-meta {
    display: grid;
    align-content: start;
    gap: 8px;
    min-width: 0;
    padding: 12px;
  }
  .document-meta strong,
  .document-meta span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .document-meta span,
  .document-meta small {
    color: #64748b;
  }
  @media (max-width: 720px) {
    .page-heading {
      display: grid;
      align-items: start;
    }
    .search-field {
      min-width: 0;
    }
  }
</style>
