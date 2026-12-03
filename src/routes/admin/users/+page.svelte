<script lang="ts">
  import AdminFormGrid from "$lib/components/AdminFormGrid.svelte";
  import AdminNav from "$lib/components/AdminNav.svelte";
  import PasswordDialog from "$lib/components/PasswordDialog.svelte";
  import { onMount } from "svelte";
  import { invalidateAll } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { isRecord } from "$lib/annotation/annotation-payload";
  import {
    parseIssuedPassword,
    type IssuedPassword,
  } from "$lib/password-issuance";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
  const m = $derived(data.messages);
  let ready = $state(false);
  let createState = $state<"idle" | "loading" | "success" | "error">("idle");
  let createMessage = $state("");
  let passwordTarget = $state<{ userId: string; loginId: string } | null>(null);
  let issuedPassword = $state<IssuedPassword | null>(null);
  onMount(() => {
    ready = true;
  });

  async function createAccount(
    event: SubmitEvent & { currentTarget: HTMLFormElement },
  ): Promise<void> {
    event.preventDefault();
    if (createState === "loading") return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    createState = "loading";
    createMessage = "";
    try {
      const response = await fetch(resolve("/api/admin/users"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          loginId: fields.get("loginId"),
          displayName: fields.get("displayName"),
          role: fields.get("role"),
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(30_000),
      });
      const payload: unknown = await response.json();
      const credential = response.ok ? parseIssuedPassword(payload) : null;
      if (credential === null) {
        createState = "error";
        createMessage =
          isRecord(payload) &&
          isRecord(payload.error) &&
          typeof payload.error.reason === "string"
            ? payload.error.reason
            : m.passwordGenerationFailed;
        return;
      }
      issuedPassword = credential;
      passwordTarget = {
        userId: credential.userId,
        loginId: credential.loginId,
      };
      createState = "success";
      form.reset();
      try {
        await invalidateAll();
      } catch {
        createMessage = m.userListRefreshFailed;
      }
    } catch {
      createState = "error";
      createMessage = m.passwordGenerationFailed;
    }
  }
</script>

<svelte:head>
  <title>{m.users} - {m.appName}</title>
</svelte:head>

<main class="page admin-layout">
  <AdminNav messages={m} current="users" />
  <section class="panel admin-main">
    <h1>{m.users}</h1>
    <p class="page-description">{m.usersPageDescription}</p>
    <AdminFormGrid
      action={resolve("/api/admin/users")}
      submitLabel={createState === "loading" ? m.generatingPassword : m.create}
      submitDisabled={!ready || createState === "loading"}
      onsubmit={createAccount}
    >
      <label class="field"
        ><span>{m.loginId}</span><input
          name="loginId"
          required
          disabled={createState === "loading"}
        /></label
      >
      <label class="field"
        ><span>{m.displayName}</span><input
          name="displayName"
          required
          disabled={createState === "loading"}
        /></label
      >
      <label class="field"
        ><span>{m.role}</span><select
          name="role"
          disabled={createState === "loading"}
          ><option value="annotator">{m.roleAnnotator}</option><option
            value="admin">{m.roleAdmin}</option
          ></select
        ></label
      >
    </AdminFormGrid>
    <p role="status" aria-live="polite">{createMessage}</p>
    <div class="user-table-scroll" role="region" aria-label={m.users}>
      <table class="table user-table">
        <colgroup>
          <col class="login-column" />
          <col />
          <col class="role-column" />
          <col class="locale-column" />
          <col class="action-column" />
        </colgroup>
        <thead
          ><tr
            ><th>{m.loginId}</th><th>{m.displayName}</th><th>{m.role}</th><th
              >{m.locale}</th
            ><th></th></tr
          ></thead
        >
        <tbody>
          {#each data.users as user (user.id)}
            <tr>
              <td>
                <form
                  id={`user-${user.id}`}
                  method="post"
                  action="?/update"
                ></form>
                <input
                  form={`user-${user.id}`}
                  type="hidden"
                  name="id"
                  value={user.id}
                />
                {user.loginId}
              </td>
              <td
                ><input
                  form={`user-${user.id}`}
                  name="displayName"
                  value={user.displayName}
                  required
                  aria-label={`${user.loginId} ${m.displayName}`}
                /></td
              >
              <td>
                <select
                  form={`user-${user.id}`}
                  name="role"
                  aria-label={`${user.loginId} ${m.role}`}
                >
                  <option value="annotator" selected={user.role === "annotator"}
                    >{m.roleAnnotator}</option
                  >
                  <option value="admin" selected={user.role === "admin"}
                    >{m.roleAdmin}</option
                  >
                </select>
              </td>
              <td>{user.locale ?? ""}</td>
              <td
                ><button form={`user-${user.id}`} class="primary" type="submit"
                  >{m.update}</button
                >
                <button
                  type="button"
                  disabled={createState === "loading"}
                  aria-label={`${user.loginId} ${m.issuePassword}`}
                  onclick={() => {
                    issuedPassword = null;
                    passwordTarget = { userId: user.id, loginId: user.loginId };
                  }}>{m.issuePassword}</button
                >
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>
</main>
{#if passwordTarget !== null}
  <PasswordDialog
    target={passwordTarget}
    initialCredential={issuedPassword}
    isSelf={passwordTarget.userId === data.currentUser?.id}
    messages={m}
    onclose={() => {
      passwordTarget = null;
      issuedPassword = null;
    }}
  />
{/if}

<style>
  .admin-layout {
    display: grid;
    grid-template-columns: 220px minmax(0, 1fr);
    gap: 18px;
  }
  .admin-main {
    padding: 16px;
    min-width: 0;
  }
  .admin-main > p[role="status"]:empty {
    display: none;
  }
  .user-table-scroll {
    overflow-x: auto;
  }
  .user-table {
    table-layout: fixed;
    min-width: 800px;
  }
  .login-column {
    width: 160px;
  }
  .role-column {
    width: 150px;
  }
  .locale-column {
    width: 90px;
  }
  .action-column {
    width: 240px;
  }
  .user-table th,
  .user-table td {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .user-table input,
  .user-table select {
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    border: 1px solid #aab4c2;
    border-radius: 6px;
    padding: 7px 9px;
    background: #ffffff;
  }
  .user-table td:last-child {
    white-space: normal;
  }
  .user-table td:last-child button {
    margin: 2px;
  }
  @media (max-width: 860px) {
    .admin-layout {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
