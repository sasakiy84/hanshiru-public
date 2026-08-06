<script lang="ts">
  import { resolve } from "$app/paths";
  import { decodeActivityPath } from "$lib/activity-log-display";
  import AdminNav from "$lib/components/AdminNav.svelte";
  import { formatTimestampToMinute } from "$lib/date-time";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
  const m = $derived(data.messages);

  function activityLogsRoute(query: string): `/admin/activity-logs?${string}` {
    return `/admin/activity-logs${query}` as `/admin/activity-logs?${string}`;
  }
</script>

<svelte:head>
  <title>{m.activityLogs} - {m.appName}</title>
</svelte:head>

<main class="page admin-layout">
  <AdminNav messages={m} current="activityLogs" />
  <section class="panel admin-main">
    <h1>{m.activityLogs}</h1>
    <p class="page-description">{m.activityLogsPageDescription}</p>

    <form method="get" class="filter-form" aria-label={m.filters}>
      <fieldset class="event-filter" aria-describedby="activity-event-filter-help">
        <legend>{m.event}</legend>
        <p id="activity-event-filter-help" class="field-help">{m.eventFilterHelp}</p>
        <div class="event-options">
          {#each data.eventCodes as eventCode (eventCode)}
            <label class="event-option">
              {#if data.filters.events.includes(eventCode)}
                <input type="checkbox" name="event" value={eventCode} checked />
              {:else}
                <input type="checkbox" name="event" value={eventCode} />
              {/if}
              <code>{eventCode}</code>
            </label>
          {/each}
        </div>
      </fieldset>
      <label class="field">
        <span>{m.users}</span>
        <select name="user">
          <option value="">{m.allUsers}</option>
          {#each data.actors as actor (actor.id)}
            <option value={actor.id} selected={data.filters.user === actor.id}>{actor.displayName} ({actor.loginId})</option>
          {/each}
        </select>
      </label>
      <label class="field">
        <span>{m.fromDateTime}</span>
        <input type="datetime-local" name="from" value={data.filters.from} />
      </label>
      <label class="field">
        <span>{m.toDateTime}</span>
        <input type="datetime-local" name="to" value={data.filters.to} />
      </label>
      <p class="timezone-help">{m.utcDateTimeHelp}</p>
      <div class="filter-actions">
        <button class="primary" type="submit">{m.filter}</button>
        <a class="button" href={resolve("/admin/activity-logs")}>{m.resetFilters}</a>
      </div>
    </form>

    <p class="result-summary">{m.totalResults.replace("{count}", String(data.totalCount))}</p>
    {#if data.records.length === 0}
      <p class="empty-state">{m.noActivityLogs}</p>
    {:else}
      <table class="table activity-table">
        <caption>{m.activityLogs}</caption>
        <thead>
          <tr>
            <th scope="col">{m.createdAt}</th>
            <th scope="col">{m.actor}</th>
            <th scope="col">{m.event}</th>
            <th scope="col">{m.targetPath}</th>
            <th scope="col">{m.sourcePath}</th>
            <th scope="col">{m.taskAndTaskPage}</th>
          </tr>
        </thead>
        <tbody>
          {#each data.records as record (record.id)}
            <tr>
              <td><time datetime={record.createdAt}>{formatTimestampToMinute(record.createdAt)}</time></td>
              <td><span>{record.actorDisplayName}</span><small>{record.actorLoginId}</small></td>
              <td><code>{record.eventCode}</code></td>
              <td><code>{decodeActivityPath(record.path)}</code></td>
              <td><code>{record.sourcePath === null ? "-" : decodeActivityPath(record.sourcePath)}</code></td>
              <td>
                {#if record.taskId !== null}<small>task: {record.taskId}</small>{/if}
                {#if record.taskPageId !== null}<small>page: {record.taskPageId}</small>{/if}
                {#if record.taskId === null && record.taskPageId === null}-{/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    {/if}

    <nav class="pagination" aria-label={m.paginationLabel}>
      {#if data.previousUrl !== null}<a class="button" href={resolve(activityLogsRoute(data.previousUrl))}>{m.previousPage}</a>{/if}
      <span>{m.pageOf.replace("{page}", String(data.page)).replace("{count}", String(data.pageCount))}</span>
      {#if data.nextUrl !== null}<a class="button" href={resolve(activityLogsRoute(data.nextUrl))}>{m.nextPage}</a>{/if}
    </nav>
  </section>
</main>

<style>
  .admin-layout {
    display: grid;
    grid-template-columns: 220px minmax(0, 1fr);
    gap: 18px;
  }
  .admin-main {
    min-width: 0;
    padding: 16px;
  }
  .filter-form {
    display: grid;
    grid-template-columns: repeat(3, minmax(190px, 1fr));
    gap: 12px;
    align-items: start;
    margin-bottom: 18px;
    padding: 14px;
    border: 1px solid #d8dee8;
    border-radius: 8px;
    background: #f8fafc;
  }
  .event-filter {
    grid-column: 1 / -1;
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  .event-filter legend {
    margin-bottom: 4px;
  }
  .field-help {
    margin: 0 0 6px;
    color: #64748b;
    font-size: 0.85rem;
  }
  .event-options {
    display: flex;
    flex-wrap: wrap;
    column-gap: 16px;
    row-gap: 4px;
    padding: 4px 8px;
    border: 1px solid #cbd5e1;
    border-radius: 6px;
    background: #ffffff;
  }
  .event-option {
    display: flex;
    min-height: 40px;
    align-items: center;
    gap: 8px;
    cursor: pointer;
  }
  .event-option input {
    margin: 0;
    accent-color: #2563eb;
  }
  .event-option code {
    overflow-wrap: anywhere;
  }
  .timezone-help {
    grid-column: 1 / -1;
    margin: -4px 0 0;
    color: #64748b;
    font-size: 0.85rem;
  }
  .filter-actions {
    grid-column: 1 / -1;
    display: flex;
    gap: 8px;
  }
  .result-summary {
    color: #475569;
  }
  .empty-state {
    padding: 28px 12px;
    text-align: center;
    color: #64748b;
  }
  .activity-table {
    font-size: 0.9rem;
  }
  .activity-table caption {
    padding: 0 0 8px;
    text-align: left;
    font-weight: 650;
  }
  .activity-table td {
    max-width: 260px;
    overflow-wrap: anywhere;
  }
  .activity-table td > span,
  .activity-table td > small {
    display: block;
  }
  .activity-table code {
    white-space: normal;
  }
  .pagination {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 12px;
    margin-top: 18px;
  }
  @media (max-width: 900px) {
    .filter-form {
      grid-template-columns: 1fr;
    }
    .timezone-help,
    .filter-actions {
      grid-column: 1;
    }
    .event-filter {
      grid-column: 1 / -1;
    }
  }
  @media (pointer: coarse) {
    .event-option {
      min-height: 48px;
    }
  }
</style>
