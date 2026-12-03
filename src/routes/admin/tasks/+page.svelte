<script lang="ts">
  import { resolve } from "$app/paths";
  import { tick } from "svelte";
  import AdminFormGrid from "$lib/components/AdminFormGrid.svelte";
  import AdminNav from "$lib/components/AdminNav.svelte";
  import { formatTimestampToMinute } from "$lib/date-time";
  import { searchDocuments } from "$lib/document-search";
  import type { DocumentRecord } from "$lib/types/domain";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
  const m = $derived(data.messages);
  let selectedDocumentId = $state("");
  let documentQuery = $state("");
  let suggestionsOpen = $state(false);
  let activeSuggestionIndex = $state(-1);
  let startPage = $state<number | undefined>(1);
  let endPage = $state<number | undefined>();
  let documentInput: HTMLInputElement;
  const selectedDocument = $derived(
    data.documents.find((document) => document.id === selectedDocumentId),
  );
  const matchingDocuments = $derived(
    searchDocuments(data.documents, documentQuery),
  );
  const suggestedDocuments = $derived(matchingDocuments.slice(0, 20));
  const suggestionCount = $derived(
    m.documentSuggestionCount
      .replace("{shown}", String(suggestedDocuments.length))
      .replace("{total}", String(matchingDocuments.length)),
  );

  function updateDocumentQuery(
    event: Event & { currentTarget: HTMLInputElement },
  ): void {
    documentQuery = event.currentTarget.value;
    selectedDocumentId = "";
    endPage = undefined;
    suggestionsOpen = true;
    activeSuggestionIndex = -1;
    const list = window.document.getElementById("task-document-options");
    if (list !== null) list.scrollTop = 0;
    event.currentTarget.setCustomValidity(
      documentQuery.trim() === "" ? "" : m.documentSelectionRequired,
    );
  }

  function selectDocument(document: DocumentRecord): void {
    selectedDocumentId = document.id;
    documentQuery = document.title;
    startPage = 1;
    endPage = document.pageCount;
    documentInput.setCustomValidity("");
    documentInput.focus();
    suggestionsOpen = false;
    activeSuggestionIndex = -1;
  }

  async function handleDocumentKeydown(event: KeyboardEvent): Promise<void> {
    if (event.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      suggestionsOpen = true;
      activeSuggestionIndex =
        event.key === "ArrowDown"
          ? Math.min(activeSuggestionIndex + 1, suggestedDocuments.length - 1)
          : activeSuggestionIndex < 0
            ? suggestedDocuments.length - 1
            : Math.max(activeSuggestionIndex - 1, 0);
      await tick();
      window.document
        .getElementById(`task-document-option-${activeSuggestionIndex}`)
        ?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter" && suggestionsOpen) {
      event.preventDefault();
      const document = suggestedDocuments[Math.max(activeSuggestionIndex, 0)];
      if (document !== undefined) selectDocument(document);
    } else if (event.key === "Escape" && suggestionsOpen) {
      event.preventDefault();
      suggestionsOpen = false;
      activeSuggestionIndex = -1;
    }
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
    <AdminFormGrid
      action="?/create"
      submitLabel={m.create}
      submitDisabled={selectedDocument === undefined ||
        selectedDocument.pageCount === 0 ||
        data.annotators.length === 0}
    >
      <div class="field document-field wide">
        <div class="field-heading">
          <label for="task-document-search">{m.documents}</label><span
            class="field-hint"
            role="status"
            >{selectedDocument === undefined
              ? ""
              : `${selectedDocument.pageCount} ${m.pageCountUnit}`}</span
          >
        </div>
        <div
          class="document-search"
          onfocusout={(event) => {
            if (
              !(event.relatedTarget instanceof Node) ||
              !event.currentTarget.contains(event.relatedTarget)
            )
              suggestionsOpen = false;
          }}
        >
          <input
            id="task-document-search"
            type="search"
            role="combobox"
            autocomplete="off"
            aria-autocomplete="list"
            aria-expanded={suggestionsOpen}
            aria-controls="task-document-options"
            aria-activedescendant={suggestionsOpen &&
            suggestedDocuments[activeSuggestionIndex] !== undefined
              ? `task-document-option-${activeSuggestionIndex}`
              : undefined}
            aria-describedby={data.documents.length === 0
              ? "task-document-search-help"
              : undefined}
            placeholder={m.documentSearchPlaceholder}
            value={documentQuery}
            bind:this={documentInput}
            required
            disabled={data.documents.length === 0}
            oninput={updateDocumentQuery}
            onfocus={() => {
              suggestionsOpen = true;
              activeSuggestionIndex = -1;
            }}
            onclick={() => {
              suggestionsOpen = true;
            }}
            onkeydown={handleDocumentKeydown}
          />
          <input type="hidden" name="documentId" value={selectedDocumentId} />
          {#if suggestionsOpen}
            <div class="document-suggestions">
              <p class="suggestion-count" role="status">
                {matchingDocuments.length === 0
                  ? m.noMatchingDocuments
                  : suggestionCount}
              </p>
              <ul
                id="task-document-options"
                role="listbox"
                aria-label={m.documents}
              >
                {#each suggestedDocuments as document, index (document.id)}
                  <li
                    id={`task-document-option-${index}`}
                    role="option"
                    aria-selected={activeSuggestionIndex === index}
                    tabindex="-1"
                    onmousedown={(event) => event.preventDefault()}
                    onclick={() => selectDocument(document)}
                    onkeydown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        selectDocument(document);
                      }
                    }}
                  >
                    <span class="suggestion-document">
                      <strong>{document.title}</strong>
                      {#if document.folderName !== document.title}<small
                          >{document.folderName}</small
                        >{/if}
                      {#if document.creator !== ""}<small
                          >{document.creator}</small
                        >{/if}
                    </span>
                    <span class="field-hint"
                      >{document.pageCount} {m.pageCountUnit}</span
                    >
                  </li>
                {/each}
              </ul>
            </div>
          {/if}
        </div>
        {#if data.documents.length === 0}
          <p id="task-document-search-help" class="field-help">
            {m.noDocuments}
          </p>
        {/if}
      </div>
      <label class="field"
        ><span>{m.assignee}</span><select name="assigneeUserId"
          >{#each data.annotators as user (user.id)}<option value={user.id}
              >{user.display_name}</option
            >{/each}</select
        ></label
      >
      <label class="field"
        ><span>{m.dueAt}</span><input
          name="dueAt"
          type="datetime-local"
        /></label
      >
      <label class="field"
        ><span>{m.startPage}</span><input
          name="startPage"
          type="number"
          min="1"
          max={selectedDocument?.pageCount}
          bind:value={startPage}
          disabled={selectedDocument === undefined}
          required
        /></label
      >
      <label class="field"
        ><span>{m.endPage}</span><input
          name="endPage"
          type="number"
          min="1"
          max={selectedDocument?.pageCount}
          bind:value={endPage}
          disabled={selectedDocument === undefined}
          required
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
  .document-search {
    position: relative;
    min-width: 0;
  }
  .document-search > input:not([type="hidden"]) {
    width: 100%;
  }
  .document-suggestions {
    position: absolute;
    inset: 100% 0 auto;
    z-index: 10;
    margin-top: 4px;
    overflow: hidden;
    border: 1px solid #aab4c2;
    border-radius: 8px;
    background: #ffffff;
    box-shadow: 0 8px 24px rgba(15, 23, 42, 0.14);
  }
  .suggestion-count {
    margin: 0;
    padding: 9px 12px;
    border-bottom: 1px solid #e2e8f0;
    color: #64748b;
    font-size: 0.82rem;
  }
  .document-suggestions ul {
    max-height: 320px;
    overflow-y: auto;
    overscroll-behavior: contain;
    margin: 0;
    padding: 4px;
    list-style: none;
  }
  .document-suggestions li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 8px;
    border-radius: 4px;
    cursor: pointer;
  }
  .document-suggestions li:hover,
  .document-suggestions li[aria-selected="true"] {
    background: #e6f4f2;
    outline: 1px solid #0f766e;
    outline-offset: -1px;
  }
  .suggestion-document {
    display: grid;
    min-width: 0;
    gap: 3px;
    overflow-wrap: anywhere;
  }
  .suggestion-document small {
    color: #64748b;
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
