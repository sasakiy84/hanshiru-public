<script lang="ts">
  import { resolve } from "$app/paths";
  import { onMount } from "svelte";
  import AnnotationCanvas from "$lib/components/AnnotationCanvas.svelte";
  import { formatTimestampToMinute } from "$lib/date-time";
  import type { PageData, ActionData } from "./$types";

  let { data, form }: { data: PageData; form: ActionData } = $props();
  const m = $derived(data.messages);
  let pickerReady = $state(false);
  onMount(() => {
    pickerReady = true;
  });
  const canReturnToEdit = $derived(
    data.selectedTaskPage?.workflowStatus === "submitted" ||
      data.selectedTaskPage?.workflowStatus === "reviewed",
  );
  const canOpenEditor = $derived(
    data.selectedTaskPage?.workflowStatus === "pending" ||
      data.selectedTaskPage?.workflowStatus === "in_progress",
  );
</script>

<svelte:head>
  <title>{m.preview} - {m.appName}</title>
</svelte:head>

<main class="annotation-page">
  <header class="annotation-header">
    <div class="header-title">
      <h1>{m.preview}</h1>
      <p class="page-description">{m.previewPageDescription}</p>
    </div>
    {#if data.options.length > 0}
      <form method="get" class="picker">
        <label class="field">
          <span>{m.previewPayload}</span>
          <select
            name="target"
            disabled={!pickerReady}
            onchange={(event) => event.currentTarget.form?.requestSubmit()}
          >
            <option value="">{m.previewImageOnly}</option>
            {#each data.options as option (option.kind === "import_candidate" ? option.importSourceId : option.taskPageId)}
              <option
                value={option.kind === "import_candidate"
                  ? `import-source:${option.importSourceId}`
                  : `task-page:${option.taskPageId}`}
                selected={data.selectedTarget ===
                  (option.kind === "import_candidate"
                    ? `import-source:${option.importSourceId}`
                    : `task-page:${option.taskPageId}`)}>{option.label}</option
              >
            {/each}
          </select>
        </label>
      </form>
    {/if}
  </header>
  {#if data.candidateMessage !== null}<p role="status">
      {data.candidateMessage}
    </p>{/if}
  {#key data.selectedTarget}
    <AnnotationCanvas
      taskId={data.selectedTaskPage?.taskId}
      taskPageId={data.selectedTaskPage?.taskPageId}
      document={data.documentState}
      categories={data.categories}
      relationTypes={data.relationTypes}
      groupTypes={data.groupTypes}
      relationTypeCompositeColors={data.relationTypeCompositeColors}
      groupTypeCompositeColors={data.groupTypeCompositeColors}
      relationTypeColorDefaults={data.relationTypeColorDefaults}
      groupTypeColorDefaults={data.groupTypeColorDefaults}
      relations={data.relations}
      remoteNodeSummaries={data.remoteNodeSummaries}
      taskPages={data.taskPages}
      workflowStatus="reviewed"
      readonly={true}
      saveUrl={null}
      messages={data.messages}
    />
  {/key}
  <aside class="comment-panel">
    <h2>{m.reviewComments}</h2>
    <p class="section-description">{m.reviewCommentsDescription}</p>
    {#if form?.message}<p>{form.message}</p>{/if}
    {#if data.selectedTaskPage !== null}
      <form method="post" action="?/comment" class="comment-form">
        <input
          type="hidden"
          name="taskId"
          value={data.selectedTaskPage.taskId}
        />
        <input
          type="hidden"
          name="taskPageId"
          value={data.selectedTaskPage.taskPageId}
        />
        <label class="field"
          ><span>{m.comment}</span><textarea name="body" required
          ></textarea></label
        >
        <button class="primary" type="submit">{m.save}</button>
      </form>
      {#if canOpenEditor}
        <a
          class="button"
          href={resolve("/annotate/[taskId]/[taskPageId]", {
            taskId: data.selectedTaskPage.taskId,
            taskPageId: data.selectedTaskPage.taskPageId,
          })}>{m.editTaskPage}</a
        >
      {/if}
      {#if canReturnToEdit}
        <form method="post" action="?/returnToEdit" class="comment-form">
          <input
            type="hidden"
            name="taskId"
            value={data.selectedTaskPage.taskId}
          />
          <input
            type="hidden"
            name="taskPageId"
            value={data.selectedTaskPage.taskPageId}
          />
          <label class="field"
            ><span>{m.returnToEditReason}</span><textarea name="body" required
            ></textarea></label
          >
          <button type="submit">{m.returnToEdit}</button>
        </form>
      {/if}
    {:else}
      <p>{m.taskPageCommentOnly}</p>
    {/if}
    <ul>
      {#each data.comments as comment (comment.id)}
        <li>
          <strong>{comment.authorDisplayName}</strong>
          <time datetime={comment.createdAt}
            >{formatTimestampToMinute(comment.createdAt)}</time
          >
          <p>{comment.body}</p>
        </li>
      {/each}
    </ul>
  </aside>
</main>

<style>
  .annotation-page {
    display: grid;
    min-height: calc(100vh - 55px);
  }
  .annotation-header {
    display: flex;
    align-items: end;
    justify-content: space-between;
    gap: 16px;
    padding: 12px 16px;
    border-bottom: 1px solid #d8dee8;
    background: #fff;
  }
  .header-title {
    display: grid;
    min-width: 0;
    gap: 4px;
  }
  .annotation-header .page-description {
    margin: 0;
    max-width: 720px;
    font-size: 0.9rem;
  }
  .picker {
    display: flex;
    align-items: end;
    gap: 8px;
  }
  .comment-panel {
    border-top: 1px solid #d8dee8;
    background: #fff;
    padding: 14px 16px;
  }
  .comment-form {
    display: grid;
    gap: 10px;
    max-width: 720px;
  }
  h1 {
    margin: 0;
  }
</style>
