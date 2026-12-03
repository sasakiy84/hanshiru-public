<script lang="ts">
  import { afterNavigate } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { onMount, type Snippet } from "svelte";
  import favicon from "$lib/assets/favicon.svg";
  import type { LayoutData } from "./$types";

  let { data, children }: { data: LayoutData; children: Snippet } = $props();
  const m = $derived(data.messages);
  let localeSelectReady = $state(false);

  onMount(() => {
    localeSelectReady = true;
  });

  afterNavigate(({ from, to }) => {
    if (data.currentUser === null || to === null) return;
    const fromPath = from?.url.pathname ?? null;
    const toPath = to.url.pathname;
    if (fromPath === toPath || toPath === resolve("/admin/activity-logs")) return;
    void fetch(resolve("/api/activity/navigation"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fromPath }),
      keepalive: true
    }).catch(() => undefined);
  });
</script>

<svelte:head>
  <link rel="icon" type="image/svg+xml" href={favicon} />
  <title>{m.appName}</title>
  <meta name="viewport" content="width=device-width, initial-scale=1" />
</svelte:head>

<header class="shell-header">
  <a class="brand" href={resolve("/")}>{m.appName}</a>
  <nav aria-label="Primary navigation">
    <a href={resolve("/")}>{m.navDocuments}</a>
    <a href={resolve("/tasks")}>{m.navTasks}</a>
    <a href={resolve("/considerations")}>{m.considerations}</a>
    {#if data.currentUser?.role === "admin"}
      <a href={resolve("/admin/users")}>{m.navAdmin}</a>
    {/if}
  </nav>
  <div class="session">
    {#if data.currentUser}
      <a href={resolve("/account")} aria-label={`${m.account}: ${data.currentUser.displayName}`}>{data.currentUser.displayName}</a>
      <form method="post" action={resolve("/api/locale")} class="locale-form">
        <input type="hidden" name="returnTo" value={data.returnTo} />
        <label>
          <select
            name="locale"
            aria-label={m.language}
            disabled={!localeSelectReady}
            onchange={(event) => event.currentTarget.form?.requestSubmit()}
          >
            <option value="ja" selected={data.locale === "ja"}
              >{m.japanese}</option
            >
            <option value="en" selected={data.locale === "en"}
              >{m.english}</option
            >
          </select>
        </label>
      </form>
      <form method="post" action={`${resolve("/login")}?/logout`}>
        <button type="submit">{m.logout}</button>
      </form>
    {:else}
      <a href={resolve("/login")}>{m.login}</a>
    {/if}
  </div>
</header>

{@render children()}

<style>
  :global(body) {
    margin: 0;
    font-family:
      Inter,
      ui-sans-serif,
      system-ui,
      -apple-system,
      BlinkMacSystemFont,
      "Segoe UI",
      sans-serif;
    color: #17202a;
    background: #f6f7f9;
  }

  :global(body:has(.annotation-workspace)) {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    height: 100dvh;
  }

  :global(a) {
    color: inherit;
  }

  :global(button),
  :global(input),
  :global(select),
  :global(textarea) {
    font: inherit;
  }

  .shell-header {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    column-gap: 24px;
    row-gap: 10px;
    padding: 12px 20px;
    border-bottom: 1px solid #d8dee8;
    background: #ffffff;
  }

  .brand {
    font-size: 18px;
    font-weight: 700;
    text-decoration: none;
  }

  nav {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  nav a,
  .session a {
    text-decoration: none;
  }

  .session {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .locale-form,
  .locale-form label {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .locale-form select {
    border: 1px solid #aab4c2;
    border-radius: 6px;
    padding: 6px 8px;
    background: #ffffff;
  }

  :global(button),
  :global(.button) {
    box-sizing: border-box;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1px solid #aab4c2;
    border-radius: 6px;
    padding: 7px 11px;
    background: #ffffff;
    color: #17202a;
    min-height: 37px;
    line-height: 1.2;
    text-decoration: none;
    text-align: center;
    white-space: nowrap;
    cursor: pointer;
  }

  :global(button.primary),
  :global(.button.primary) {
    border-color: #0f766e;
    background: #0f766e;
    color: #ffffff;
  }

  :global(.form-grid > button),
  :global(.filter-grid > button),
  :global(.snapshot-form > button),
  :global(.settings-form > button) {
    justify-self: start;
  }

  :global(button:disabled) {
    cursor: not-allowed;
    opacity: 0.55;
  }

  :global(main.page) {
    max-width: 1180px;
    margin: 0 auto;
    padding: 24px 20px 48px;
  }

  :global(.panel) {
    box-sizing: border-box;
    border: 1px solid #d8dee8;
    border-radius: 8px;
    background: #ffffff;
  }

  :global(.page-description),
  :global(.section-description) {
    max-width: 760px;
    margin: -4px 0 18px;
    color: #64748b;
    line-height: 1.55;
  }

  :global(.section-description) {
    margin: -2px 0 2px;
    font-size: 0.92rem;
  }

  :global(.page-heading .page-description) {
    margin: 6px 0 0;
  }

  :global(.table) {
    width: 100%;
    border-collapse: collapse;
  }

  :global(.table th),
  :global(.table td) {
    padding: 10px 12px;
    border-bottom: 1px solid #e7ebf0;
    text-align: left;
    vertical-align: middle;
    line-height: 1.35;
  }

  :global(.table th > *),
  :global(.table td > *) {
    vertical-align: middle;
  }

  :global(.table form),
  :global(.table .actions),
  :global(.table .button),
  :global(.table button) {
    align-items: center;
  }

  :global(input[type="checkbox"]) {
    box-sizing: border-box;
    display: inline-grid;
    place-content: center;
    width: 18px;
    height: 18px;
    margin: 0;
    border: 1.5px solid #7b8794;
    border-radius: 5px;
    appearance: none;
    background: #ffffff;
    accent-color: #0f766e;
    vertical-align: middle;
  }

  :global(input[type="checkbox"]::before) {
    content: "";
    width: 10px;
    height: 10px;
    clip-path: polygon(14% 44%, 0 59%, 40% 100%, 100% 16%, 84% 0, 37% 64%);
    transform: scale(0);
    background: #ffffff;
  }

  :global(input[type="checkbox"]:checked) {
    border-color: #0f766e;
    background: #0f766e;
  }

  :global(input[type="checkbox"]:checked::before) {
    transform: scale(1);
  }

  :global(input[type="checkbox"]:focus-visible) {
    outline: 2px solid #14b8a6;
    outline-offset: 2px;
  }

  :global(label:has(> input[type="checkbox"])) {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    line-height: 1.3;
  }

  :global(.field) {
    display: grid;
    gap: 6px;
  }

  :global(.field input),
  :global(.field select),
  :global(.field textarea) {
    box-sizing: border-box;
    width: 100%;
    border: 1px solid #aab4c2;
    border-radius: 6px;
    padding: 8px 10px;
    background: #ffffff;
  }

  @media (max-width: 860px) {
    :global(.admin-layout) {
      grid-template-columns: minmax(0, 1fr) !important;
    }

    :global(.admin-main),
    :global(.panel) {
      min-width: 0;
    }

    :global(.table) {
      display: block;
      max-width: 100%;
      overflow-x: auto;
      white-space: nowrap;
    }
  }

  @media (max-width: 720px) {
    .shell-header {
      grid-template-columns: 1fr;
      gap: 10px;
      padding: 10px 14px;
    }

    nav,
    .session,
    .locale-form,
    .locale-form label {
      flex-wrap: wrap;
    }

    .session {
      align-items: flex-start;
      gap: 8px;
    }

    :global(main.page) {
      padding: 18px 14px 40px;
    }
  }
</style>
