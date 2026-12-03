<script lang="ts">
  import { resolve } from "$app/paths";
  import type { DocumentRecord } from "$lib/types/domain";

  let {
    document,
    pageCountUnit,
    compact = false,
  }: {
    document: Pick<DocumentRecord, "title" | "folderName" | "pageCount"> & {
      firstPageImageUrl: string | null;
      firstPageFileName: string | null;
    };
    pageCountUnit: string;
    compact?: boolean;
  } = $props();
</script>

<a
  class="document-card panel"
  class:compact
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
    <strong title={document.title}>{document.title}</strong>
    <span>{document.folderName}</span>
    <small>{document.pageCount} {pageCountUnit}</small>
  </div>
</a>

<style>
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
    position: relative;
    display: grid;
    place-items: center;
    min-width: 0;
    aspect-ratio: 4 / 3;
    overflow: hidden;
    background: #f8fafc;
    color: #64748b;
  }
  .document-preview img {
    position: absolute;
    inset: 0;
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
  .compact {
    grid-template-columns: 64px minmax(0, 1fr);
    grid-template-rows: 1fr;
  }
  .compact .document-preview {
    aspect-ratio: auto;
    height: 96px;
  }
  .compact .document-meta {
    gap: 6px;
    padding: 10px;
  }
</style>
