<script lang="ts">
  import { resolve } from "$app/paths";
  import { rememberRecentDocument } from "$lib/recent-documents";
  import { formatTimestampToMinute } from "$lib/date-time";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
  const m = $derived(data.messages);
  $effect(() => {
    const folder = data.taskPages[0]?.documentFolder;
    if (folder !== undefined) rememberRecentDocument(folder);
  });
</script>

<svelte:head>
  <title>{data.task.documentTitle} - {m.tasks} - {m.appName}</title>
</svelte:head>

<main class="page task-detail">
  <section class="panel task-summary">
    <div>
      <h1>{data.task.documentTitle}</h1>
      <dl>
        <div>
          <dt>{m.status}</dt>
          <dd>{data.task.workflowStatus}</dd>
        </div>
        <div>
          <dt>{m.assignee}</dt>
          <dd>{data.task.assigneeDisplayName}</dd>
        </div>
        <div>
          <dt>{m.dueAt}</dt>
          <dd>{formatTimestampToMinute(data.task.dueAt)}</dd>
        </div>
        <div class="note-item">
          <dt>{m.note}</dt>
          <dd class="task-note">
            {data.task.note.trim() === "" ? "-" : data.task.note}
          </dd>
        </div>
      </dl>
    </div>
    <div class="task-actions">
      <button type="button" popovertarget="task-json-options">JSON</button>
      <div class="json-options" id="task-json-options" popover>
        <a
          href={resolve("/api/tasks/[taskId]/annotations", { taskId: data.task.id })}
          target="_blank"
          rel="noopener"
        >{m.viewInBrowser}</a>
        <a
          href={resolve("/api/tasks/[taskId]/annotations?download=1", { taskId: data.task.id })}
          data-sveltekit-reload
        >{m.download}</a>
      </div>
      <a class="button" href={resolve("/tasks")}>{m.tasks}</a>
    </div>
  </section>

  <section class="panel page-panel">
    <h2>{m.pageList}</h2>
    <div class="task-page-grid" aria-label={m.pageList}>
      {#each data.taskPages as page (page.id)}
        <a
          class="task-page-card"
          href={resolve("/annotate/[taskId]/[taskPageId]", {
            taskId: page.taskId,
            taskPageId: page.id,
          })}
        >
          <div class="page-preview">
            <img src={page.imageUrl} alt="" loading="lazy" />
          </div>
          <div class="task-page-content">
            <div class="page-meta">
              <strong>{m.page} {page.taskPageOrder}</strong>
              <span title={page.fileName}>{page.fileName}</span>
              <small>{m.saved}: {formatTimestampToMinute(page.lastSavedAt)}</small>
            </div>
          </div>
        </a>
      {/each}
    </div>
  </section>
</main>

<style>
  .task-detail {
    display: grid;
    gap: 18px;
  }
  .task-summary,
  .page-panel {
    padding: 16px;
  }
  .task-summary {
    display: flex;
    align-items: start;
    justify-content: space-between;
    gap: 16px;
  }
  .task-actions {
    display: flex;
    justify-self: end;
    gap: 8px;
  }
  .json-options {
    max-width: calc(100vw - 32px);
    padding: 4px;
    border: 1px solid #d8dee8;
    border-radius: 8px;
    background: #ffffff;
    box-shadow: 0 6px 20px rgb(15 23 42 / 12%);
    color: #17202a;
  }
  .json-options:popover-open {
    display: grid;
  }
  @supports (position-area: bottom span-left) {
    .json-options {
      position-area: bottom span-left;
      justify-self: end;
      margin: 4px 0 0;
    }
  }
  .json-options a {
    border-radius: 4px;
    padding: 8px 12px;
    color: inherit;
    text-decoration: none;
  }
  .json-options a:hover,
  .json-options a:focus-visible {
    background: #eef8f7;
  }
  h1,
  h2,
  dl {
    margin: 0;
  }
  dl {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
    margin-top: 12px;
  }
  dt {
    font-size: 0.85rem;
    color: #64748b;
  }
  dd {
    margin: 0;
  }
  .note-item {
    grid-column: 1 / -1;
  }
  .task-note {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .page-panel {
    display: grid;
    gap: 14px;
  }
  .task-page-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: 14px;
  }
  .task-page-card {
    box-sizing: border-box;
    display: grid;
    min-width: 0;
    gap: 0;
    border: 1px solid #e7ebf0;
    border-radius: 8px;
    background: #ffffff;
    color: inherit;
    padding: 0;
    overflow: clip;
    text-decoration: none;
  }
  .task-page-card:focus-visible {
    outline: 3px solid #0f766e;
    outline-offset: 2px;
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
  .task-page-content {
    display: grid;
    align-content: start;
    padding: 10px;
  }
  .page-meta {
    display: grid;
    min-width: 0;
    gap: 3px;
  }
  .page-meta span {
    overflow: hidden;
    color: #64748b;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .page-meta small {
    color: #64748b;
    overflow-wrap: anywhere;
  }
  @media (max-width: 720px) {
    .task-summary {
      display: grid;
    }
    dl {
      grid-template-columns: 1fr;
    }
    .task-page-grid {
      grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    }
  }
</style>
