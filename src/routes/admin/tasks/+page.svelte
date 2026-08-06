<script lang="ts">
  import { resolve } from "$app/paths";
  import AdminFormGrid from "$lib/components/AdminFormGrid.svelte";
  import AdminNav from "$lib/components/AdminNav.svelte";
  import { formatTimestampToMinute } from "$lib/date-time";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
  const m = $derived(data.messages);
  let selectedDocumentId = $state("");
  const selectedDocument = $derived(
    data.documents.find((document) => document.id === selectedDocumentId) ??
      data.documents[0],
  );

  function updateSelectedDocument(event: Event): void {
    if (event.currentTarget instanceof HTMLSelectElement)
      selectedDocumentId = event.currentTarget.value;
  }
</script>

<svelte:head>
  <title>{m.tasks} - {m.appName}</title>
</svelte:head>

<main class="page admin-layout">
  <AdminNav messages={m} current="tasks" />
  <section class="panel admin-main">
    <h1>{m.tasks}</h1>
    <p class="page-description">{m.tasksPageDescription}</p>
    <AdminFormGrid action="?/create" submitLabel={m.create}>
      <label class="field document-field"
        ><span class="field-heading"
          ><span>{m.documents}</span><span class="field-hint"
            >{selectedDocument?.pageCount ?? 0} {m.pageCountUnit}</span
          ></span
        ><select name="documentId" onchange={updateSelectedDocument}
          >{#each data.documents as document (document.id)}<option
              value={document.id}>{document.title}</option
            >{/each}</select
        ></label
      >
      <label class="field"
        ><span>{m.assignee}</span><select name="assigneeUserId"
          >{#each data.annotators as user (user.id)}<option value={user.id}
              >{user.display_name}</option
            >{/each}</select
        ></label
      >
      <label class="field"
        ><span>{m.startPage}</span><input
          name="startPage"
          type="number"
          min="1"
          max={selectedDocument?.pageCount}
          value="1"
        /></label
      >
      <label class="field"
        ><span>{m.endPage}</span><input
          name="endPage"
          type="number"
          min="1"
          max={selectedDocument?.pageCount}
          value="1"
        /></label
      >
      <label class="field"
        ><span>{m.dueAt}</span><input
          name="dueAt"
          type="datetime-local"
        /></label
      >
      <label class="field wide"
        ><span>{m.note}</span><textarea name="note"></textarea></label
      >
    </AdminFormGrid>

    <form method="get" class="filter-grid" aria-label={m.filters}>
      <label class="field"
        ><span>{m.status}</span><select name="workflowStatus">
          <option value="all" selected={data.filters.workflowStatus === "all"}
            >{m.allStatuses}</option
          >
          {#each data.workflowStatuses as status (status)}<option
              value={status}
              selected={data.filters.workflowStatus === status}>{status}</option
            >{/each}
        </select></label
      >
      <label class="field"
        ><span>{m.assignee}</span><select name="assigneeUserId">
          <option value="all" selected={data.filters.assigneeUserId === "all"}
            >{m.allAssignees}</option
          >
          {#each data.annotators as user (user.id)}<option
              value={user.id}
              selected={data.filters.assigneeUserId === user.id}
              >{user.display_name}</option
            >{/each}
        </select></label
      >
      <label class="field"
        ><span>{m.documents}</span><select name="documentId">
          <option value="all" selected={data.filters.documentId === "all"}
            >{m.allDocuments}</option
          >
          {#each data.documents as document (document.id)}<option
              value={document.id}
              selected={data.filters.documentId === document.id}
              >{document.title}</option
            >{/each}
        </select></label
      >
      <label class="field"
        ><span>{m.search}</span><input
          name="q"
          value={data.filters.query}
        /></label
      >
      <button type="submit">{m.filter}</button>
    </form>

    <div class="task-list" role="list" aria-label={m.tasks}>
      {#each data.tasks as task (task.id)}
        <article class="task-card" role="listitem">
          <header class="task-card-header">
            <div class="task-title">
              <a href={resolve("/tasks/[taskId]", { taskId: task.id })}
                >{task.documentTitle}</a
              >
              <div class="task-meta">
                <span class={["status-pill", `status-${task.workflowStatus}`]}
                  >{task.workflowStatus}</span
                >
                <span>{m.dueAt}: {formatTimestampToMinute(task.dueAt)}</span>
              </div>
            </div>
            <div class="progress-block">
              <span class="progress-label">{m.progress}</span>
              <span class="progress-value"
                >{task.savedPageCount} / {task.totalPageCount}</span
              >
              <span class="progress-track" aria-hidden="true"
                ><span
                  style:--progress={`${task.totalPageCount === 0 ? 0 : Math.round((task.savedPageCount / task.totalPageCount) * 100)}%`}
                ></span></span
              >
            </div>
          </header>

          <div class="task-card-body">
            <section class="task-section">
              <h2>{m.assignee}</h2>
              <form method="post" action="?/assign" class="assign-form">
                <input type="hidden" name="taskId" value={task.id} />
                <select name="assigneeUserId" aria-label={m.assignee}>
                  {#each data.annotators as user (user.id)}<option
                      value={user.id}
                      selected={task.assigneeUserId === user.id}
                      >{user.display_name}</option
                    >{/each}
                </select>
                <button type="submit">{m.update}</button>
              </form>
            </section>

            <section class="task-section workflow-section">
              <h2>{m.workflow}</h2>
              <div class="actions">
                {#if task.workflowStatus === "submitted"}
                  <form method="post" action="?/review" class="compact-action">
                    <input type="hidden" name="taskId" value={task.id} /><button
                      type="submit">{m.review}</button
                    >
                  </form>
                  <form method="post" action="?/return" class="reason-action">
                    <input type="hidden" name="taskId" value={task.id} /><input
                      name="body"
                      placeholder={m.reason}
                    /><button type="submit">{m.returnTask}</button>
                  </form>
                {/if}
                {#if task.workflowStatus === "reviewed"}
                  <form method="post" action="?/return" class="reason-action">
                    <input type="hidden" name="taskId" value={task.id} /><input
                      name="body"
                      placeholder={m.reason}
                    /><button type="submit">{m.returnTask}</button>
                  </form>
                {/if}
                {#if task.workflowStatus === "pending" || task.workflowStatus === "in_progress"}
                  <form method="post" action="?/block" class="reason-action">
                    <input type="hidden" name="taskId" value={task.id} /><input
                      name="body"
                      placeholder={m.reason}
                    /><button type="submit">{m.block}</button>
                  </form>
                {/if}
                {#if task.workflowStatus === "blocked"}
                  <form method="post" action="?/unblock" class="compact-action">
                    <input type="hidden" name="taskId" value={task.id} /><button
                      type="submit">{m.unblock}</button
                    >
                  </form>
                {/if}
              </div>
            </section>
          </div>
        </article>
      {:else}
        <p class="empty-state">{m.noAssignedTasks}</p>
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
  .filter-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr)) auto;
    gap: 12px;
    margin-bottom: 18px;
    align-items: end;
  }
  .admin-main input:not([type="hidden"]),
  .admin-main select,
  .admin-main button {
    height: 37px;
  }
  .admin-main input:not([type="hidden"]),
  .admin-main select {
    box-sizing: border-box;
    min-width: 0;
    border: 1px solid #aab4c2;
    border-radius: 6px;
    background: #ffffff;
    padding: 7px 10px;
  }
  .filter-grid button {
    align-self: end;
  }
  .field-heading {
    display: flex;
    gap: 10px;
    align-items: center;
    justify-content: space-between;
    min-width: 0;
  }
  .field-heading > span:first-child {
    min-width: 0;
  }
  .field-hint {
    flex: 0 0 auto;
    color: #64748b;
    font-size: 0.82rem;
    line-height: 1.3;
  }
  .task-list {
    display: grid;
    gap: 12px;
  }
  .task-card {
    display: grid;
    gap: 14px;
    border: 1px solid #d7dee8;
    border-radius: 8px;
    background: #ffffff;
    padding: 14px;
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
  }
  .task-card-header {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(150px, 190px);
    gap: 14px;
    align-items: start;
  }
  .task-title {
    display: grid;
    min-width: 0;
    gap: 7px;
  }
  .task-title a {
    display: -webkit-box;
    overflow: clip;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    text-decoration: none;
    font-weight: 700;
    line-height: 1.35;
    color: #0f172a;
  }
  .task-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 12px;
    align-items: center;
    color: #475569;
    font-size: 0.86rem;
  }
  .status-pill {
    display: inline-flex;
    min-height: 26px;
    align-items: center;
    border-radius: 999px;
    background: #eef2f7;
    padding: 0 9px;
    font-size: 0.82rem;
    font-weight: 650;
    line-height: 1;
    color: #334155;
  }
  .status-submitted,
  .status-reviewed {
    background: #dff7ed;
    color: #0f5f46;
  }
  .status-blocked {
    background: #fee2e2;
    color: #991b1b;
  }
  .status-in_progress {
    background: #dbeafe;
    color: #1d4ed8;
  }
  .progress-block {
    display: grid;
    gap: 5px;
  }
  .progress-label {
    font-size: 0.76rem;
    font-weight: 650;
    color: #64748b;
  }
  .progress-value {
    display: block;
    line-height: 1.2;
    white-space: nowrap;
    font-weight: 650;
    color: #0f172a;
  }
  .progress-track {
    display: block;
    height: 6px;
    margin-top: 7px;
    overflow: hidden;
    border-radius: 999px;
    background: #e7ebf0;
  }
  .progress-track span {
    display: block;
    width: var(--progress);
    height: 100%;
    border-radius: inherit;
    background: #0f766e;
  }
  .task-card-body {
    display: grid;
    grid-template-columns: minmax(240px, 0.8fr) minmax(280px, 1.2fr);
    gap: 12px;
  }
  .task-section {
    display: grid;
    align-content: start;
    gap: 8px;
    min-width: 0;
    border-radius: 7px;
    background: #f8fafc;
    padding: 10px;
  }
  .task-section h2 {
    margin: 0;
    color: #475569;
    font-size: 0.78rem;
    font-weight: 700;
    line-height: 1.2;
  }
  .assign-form {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 8px;
    align-items: center;
  }
  .actions {
    display: grid;
    grid-template-columns: 1fr;
    gap: 8px;
    white-space: normal;
  }
  .actions form {
    min-width: 0;
  }
  .compact-action {
    display: flex;
    align-items: center;
  }
  .compact-action button {
    min-width: 112px;
  }
  .reason-action {
    display: grid;
    grid-template-columns: minmax(120px, 1fr) auto;
    gap: 8px;
    align-items: center;
  }
  .reason-action input {
    width: 100%;
  }
  .empty-state {
    margin: 0;
    border: 1px dashed #cbd5e1;
    border-radius: 8px;
    padding: 20px;
    color: #64748b;
  }
  @media (max-width: 860px) {
    .admin-layout {
      grid-template-columns: 1fr;
    }
    .filter-grid {
      grid-template-columns: 1fr;
    }
    .task-card-header,
    .task-card-body {
      grid-template-columns: 1fr;
    }
    .reason-action {
      grid-template-columns: 1fr;
    }
    .compact-action button,
    .reason-action button {
      width: 100%;
    }
  }
</style>
