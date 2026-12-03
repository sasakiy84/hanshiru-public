<script lang="ts">
  import { resolve } from "$app/paths";
  import type { MessageBundle } from "$lib/i18n/messages";

  let {
    backTarget,
    backLabel,
    pageNumber,
    totalPages,
    fileName,
    hasPrevious,
    hasNext,
    hasLatestSavedPage = false,
    onLatestSavedPageNavigate,
    navigationPending = false,
    messages,
    onNavigate,
    onBack,
  }: {
    backTarget:
      | { kind: "tasks" }
      | { kind: "document"; documentFolder: string };
    backLabel: string;
    pageNumber: number;
    totalPages: number;
    fileName: string;
    hasPrevious: boolean;
    hasNext: boolean;
    hasLatestSavedPage?: boolean;
    onLatestSavedPageNavigate?: () => void;
    navigationPending?: boolean;
    messages: MessageBundle;
    onNavigate: (direction: "previous" | "next") => void;
    onBack?: (event: MouseEvent) => void;
  } = $props();

</script>

<section class="page-summary">
  {#if backTarget.kind === "tasks"}
    <a class="back-link" href={resolve("/tasks")} onclick={onBack}
      >{backLabel}</a
    >
  {:else}
    <a
      class="back-link"
      href={resolve("/documents/[documentFolder]", {
          documentFolder: backTarget.documentFolder,
        })}
      onclick={onBack}>{backLabel}</a
    >
  {/if}
  <h1>{messages.page} {pageNumber}/{totalPages}</h1>
  <p>{fileName}</p>
</section>
<nav class="page-navigation" aria-label={messages.page}>
  <button
    type="button"
    disabled={navigationPending || !hasPrevious}
    onclick={() => onNavigate("previous")}>{messages.previousPage}</button
  >
  <button
    type="button"
    disabled={navigationPending || !hasNext}
    onclick={() => onNavigate("next")}>{messages.nextPage}</button
  >
  {#if onLatestSavedPageNavigate !== undefined}
    <button
      type="button"
      disabled={navigationPending || !hasLatestSavedPage}
      onclick={onLatestSavedPageNavigate}>{messages.latestSavedPage}</button
    >
  {/if}
</nav>

<style>
  .page-summary,
  .page-navigation {
    box-sizing: border-box;
    min-width: 0;
    max-width: 100%;
  }
  .page-summary {
    display: grid;
    gap: 4px;
  }
  .page-summary h1,
  .page-summary p {
    margin: 0;
  }
  .page-summary h1 {
    font-size: 1rem;
  }
  .page-summary p,
  .back-link {
    display: block;
    max-width: 100%;
    overflow: hidden;
    color: #64748b;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .back-link {
    text-decoration: none;
  }
  .page-navigation {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);
    gap: 8px;
  }
  .page-navigation button {
    width: 100%;
    text-align: center;
  }
</style>
