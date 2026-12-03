<script lang="ts">
  import { resolve } from "$app/paths";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
  const m = $derived(data.messages);

  function confirmSubmit(
    event: SubmitEvent,
    unsavedTaskPageCount: number,
  ): void {
    // task 提出時は未保存 page があっても進めるため、クリック時に確認 dialog を挟む。
    if (unsavedTaskPageCount === 0) return;
    if (
      !window.confirm(
        m.submitUnsavedPagesConfirm.replace(
          "{count}",
          String(unsavedTaskPageCount),
        ),
      )
    ) {
      event.preventDefault();
    }
  }
</script>

<svelte:head>
  <title>{m.tasks} - {m.appName}</title>
</svelte:head>

{#snippet considerationCount(taskId: string, count: number)}
  {#if count > 0}
    <a
      href={resolve(`/considerations?taskId=${encodeURIComponent(taskId)}`)}
      aria-label={`${m.considerations} ${m.considerationCount.replace("{count}", String(count))}`}
      >{m.considerationCount.replace("{count}", String(count))}</a
    >
  {:else}
    <span class="count-zero"
      >{m.considerationCount.replace("{count}", "0")}</span
    >
  {/if}
{/snippet}

<main class="page task-layout">
  <section class="panel task-panel">
    <h1>{m.tasks}</h1>
    <table class="table task-table">
      <colgroup>
        <col />
        <col class="status-column" />
        <col class="assignee-column" />
        <col class="progress-column" />
        <col class="consideration-column" />
        <col class="action-column" />
      </colgroup>
      <thead
        ><tr
          ><th>{m.documents}</th><th>{m.status}</th><th>{m.assignee}</th><th
            >{m.progress}</th
          ><th class="consideration-column">{m.considerations}</th><th></th></tr
        ></thead
      >
      <tbody>
        {#each data.tasks as task (task.id)}
          <tr>
            <td>{task.documentTitle}</td>
            <td>{task.workflowStatus}</td>
            <td>{task.assigneeDisplayName}</td>
            <td>
              {task.totalPageCount - task.unsavedTaskPageCount} / {task.totalPageCount}
              <span class="consideration-mobile">
                {m.considerations}
                {@render considerationCount(task.id, task.considerationCount)}
              </span>
            </td>
            <td class="consideration-column"
              >{@render considerationCount(
                task.id,
                task.considerationCount,
              )}</td
            >
            <td class="actions">
              <a
                class="button"
                href={resolve("/tasks/[taskId]", { taskId: task.id })}
                >{m.open}</a
              >
              {#if task.workflowStatus === "in_progress"}
                <form
                  method="post"
                  action="?/submit"
                  onsubmit={(event) =>
                    confirmSubmit(event, task.unsavedTaskPageCount)}
                >
                  <input type="hidden" name="taskId" value={task.id} />
                  <button type="submit">{m.submit}</button>
                </form>
              {/if}
            </td>
          </tr>
        {:else}
          <tr><td colspan="6">{m.noAssignedTasks}</td></tr>
        {/each}
      </tbody>
    </table>
  </section>
</main>

<style>
  .task-layout {
    display: grid;
    gap: 18px;
  }
  .task-panel {
    padding: 16px;
    min-width: 0;
  }
  .task-panel h1 {
    margin-top: 0;
  }
  .task-table {
    table-layout: fixed;
  }
  .status-column {
    width: 130px;
  }
  .assignee-column {
    width: 150px;
  }
  .progress-column {
    width: 96px;
  }
  .action-column {
    width: 180px;
  }
  .consideration-column {
    width: 90px;
  }
  .consideration-mobile {
    display: none;
  }
  .count-zero {
    color: #64748b;
  }
  .task-table th,
  .task-table td {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    white-space: normal;
  }
  .actions form {
    display: inline-flex;
    align-items: center;
  }
  @media (max-width: 860px) {
    .consideration-column {
      display: none;
    }
    .consideration-mobile {
      display: block;
      margin-top: 4px;
      font-size: 0.875rem;
    }
    .progress-column {
      width: 116px;
    }
  }
  @media (max-width: 720px) {
    .assignee-column {
      width: 130px;
    }
    .action-column {
      width: 150px;
    }
  }
</style>
