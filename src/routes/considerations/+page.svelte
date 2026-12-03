<script lang="ts">
  import { resolve } from "$app/paths";
  import { onMount } from "svelte";
  import AnnotationCropPreview from "$lib/components/AnnotationCropPreview.svelte";
  import { formatTimestampToMinute } from "$lib/date-time";
  import type { PageData } from "./$types";
  let { data }: { data: PageData } = $props();
  const m = $derived(data.messages);
  let filterReady = $state(false);
  onMount(() => {
    filterReady = true;
  });

  function paginationQuery(pageNumber: number): string {
    const params = new URLSearchParams({ page: String(pageNumber) });
    if (data.taskId !== null) params.set("taskId", data.taskId);
    return params.toString();
  }
</script>

<svelte:head><title>{m.considerations} - {m.appName}</title></svelte:head>

<main class="page consideration-page">
  <h1>{m.considerations} <small>({data.total})</small></h1>
  <form method="get" action={resolve("/considerations")} class="filters">
    <label for="consideration-task">{m.task}</label>
    <select
      id="consideration-task"
      name="taskId"
      value={data.taskId ?? ""}
      disabled={!filterReady}
      onchange={(event) => event.currentTarget.form?.requestSubmit()}
    >
      <option value="">{m.allTasks}</option>
      {#each data.tasks as task (task.id)}
        <option value={task.id}
          >{task.documentTitle} · {task.assigneeDisplayName}{task.note
            ? ` · ${task.note}`
            : ""}</option
        >
      {/each}
    </select>
  </form>
  {#if data.entries.length === 0}
    <p>{m.noConsiderations}</p>
  {:else}
    <ul class="consideration-list" aria-label={m.considerations}>
      {#each data.entries as entry (`${entry.taskPageId}:${entry.boxId}`)}
        <li>
          <a
            class="consideration-link"
            href={resolve(
              `/annotate/[taskId]/[taskPageId]?boxId=${encodeURIComponent(entry.boxId)}`,
              { taskId: entry.taskId, taskPageId: entry.taskPageId },
            )}
          >
            <AnnotationCropPreview
              imageUrl={entry.imageUrl}
              imageWidth={entry.imageWidth}
              imageHeight={entry.imageHeight}
              xyxyNormalized={entry.xyxyNormalized}
              label={`${entry.documentTitle} ${m.page} ${entry.pageNumber}`}
              previewWidth={120}
              previewHeight={90}
            />
            <span class="entry-detail">
              <strong
                >{entry.documentTitle} · {m.page} {entry.pageNumber}</strong
              >
              <span class="file-name">{entry.fileName}</span>
              {#if entry.memo !== ""}<span class="memo">{entry.memo}</span>{/if}
              <small
                >{entry.createdByDisplayName} · {formatTimestampToMinute(
                  entry.createdAt,
                )}</small
              >
            </span>
          </a>
        </li>
      {/each}
    </ul>
  {/if}
  {#if data.pageCount > 1}
    <nav class="pagination" aria-label={m.page}>
      {#if data.pageNumber > 1}<a
          href={resolve(
            `/considerations?${paginationQuery(data.pageNumber - 1)}`,
          )}>{m.previousPage}</a
        >{/if}
      <span>{data.pageNumber}/{data.pageCount}</span>
      {#if data.pageNumber < data.pageCount}<a
          href={resolve(
            `/considerations?${paginationQuery(data.pageNumber + 1)}`,
          )}>{m.nextPage}</a
        >{/if}
    </nav>
  {/if}
</main>

<style>
  .consideration-page {
    max-width: 1100px;
    margin-inline: auto;
  }
  h1 small {
    color: #64748b;
    font-size: 1rem;
    font-weight: 400;
  }
  .filters {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .filters select {
    width: 100%;
    max-width: 640px;
    min-width: 0;
    min-height: 38px;
    padding: 8px 10px;
    border: 1px solid #a8b5c6;
    border-radius: 6px;
    background: #fff;
    color: inherit;
    font: inherit;
  }
  .filters label {
    flex-shrink: 0;
  }
  .consideration-list {
    list-style: none;
    padding: 0;
    margin: 24px 0;
  }
  .consideration-list li {
    border-bottom: 1px solid #d8dee8;
  }
  .consideration-link {
    display: flex;
    align-items: flex-start;
    gap: 16px;
    padding: 16px 0;
    text-decoration: none;
  }
  .consideration-link:hover strong {
    text-decoration: underline;
  }
  .entry-detail {
    display: grid;
    gap: 6px;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .file-name,
  small {
    color: #64748b;
  }
  .memo {
    white-space: pre-wrap;
  }
  .pagination {
    display: flex;
    justify-content: center;
    gap: 20px;
  }
  @media (max-width: 480px) {
    .consideration-link {
      gap: 10px;
    }
  }
</style>
