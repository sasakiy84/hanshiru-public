<script lang="ts">
  import { onMount } from "svelte";
  import DocumentCard from "$lib/components/DocumentCard.svelte";
  import {
    readRecentDocumentFolders,
    recentDocumentsStorageKey,
  } from "$lib/recent-documents";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
  const m = $derived(data.messages);
  let query = $state("");
  let recentFolders = $state<string[]>([]);
  onMount(() => {
    recentFolders = readRecentDocumentFolders();
    const handleStorage = (event: StorageEvent): void => {
      if (event.key === recentDocumentsStorageKey || event.key === null)
        recentFolders = readRecentDocumentFolders();
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  });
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
  const recentDocuments = $derived(
    recentFolders.flatMap((folder) => {
      const document = data.documents.find(
        (document) => document.folderName === folder,
      );
      return document === undefined ? [] : [document];
    }),
  );
  const showRecent = $derived(
    queryTerms.length === 0 && recentDocuments.length > 0,
  );
  const recentFolderSet = $derived(
    new Set(recentDocuments.map((document) => document.folderName)),
  );
  const displayedDocuments = $derived(
    showRecent
      ? filteredDocuments.filter(
          (document) => !recentFolderSet.has(document.folderName),
        )
      : filteredDocuments,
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
  {#if showRecent}
    <section class="recent-documents" aria-labelledby="recent-documents-title">
      <h2 id="recent-documents-title">{m.recentDocuments}</h2>
      <div class="document-grid">
        {#each recentDocuments as document (document.id)}
          <DocumentCard {document} pageCountUnit={m.pageCountUnit} compact />
        {/each}
      </div>
    </section>
  {/if}
  {#if !showRecent || displayedDocuments.length > 0}
    {#if showRecent}<h2>{m.otherDocuments}</h2>{/if}
    <section
      class="document-grid"
      aria-label={showRecent ? m.otherDocuments : m.documents}
    >
      {#each displayedDocuments as document (document.id)}
        <DocumentCard {document} pageCountUnit={m.pageCountUnit} />
      {:else}
        <p>{m.noDocuments}</p>
      {/each}
    </section>
  {/if}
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
  .recent-documents {
    margin-bottom: 28px;
  }
  h2 {
    margin: 0 0 12px;
    font-size: 1.05rem;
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
