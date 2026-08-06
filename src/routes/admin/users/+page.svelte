<script lang="ts">
  import AdminFormGrid from "$lib/components/AdminFormGrid.svelte";
  import AdminNav from "$lib/components/AdminNav.svelte";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
  const m = $derived(data.messages);
</script>

<svelte:head>
  <title>{m.users} - {m.appName}</title>
</svelte:head>

<main class="page admin-layout">
  <AdminNav messages={m} current="users" />
  <section class="panel admin-main">
    <h1>{m.users}</h1>
    <p class="page-description">{m.usersPageDescription}</p>
    <AdminFormGrid action="?/create" submitLabel={m.create}>
      <label class="field"
        ><span>{m.loginId}</span><input name="loginId" required /></label
      >
      <label class="field"
        ><span>{m.displayName}</span><input
          name="displayName"
          required
        /></label
      >
      <label class="field"
        ><span>{m.role}</span><select name="role"
          ><option value="annotator">{m.roleAnnotator}</option><option
            value="admin">{m.roleAdmin}</option
          ></select
        ></label
      >
      <label class="field"
        ><span>{m.password}</span><input
          name="password"
          type="password"
          required
        /></label
      >
    </AdminFormGrid>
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
              ></td
            >
          </tr>
        {/each}
      </tbody>
    </table>
  </section>
</main>

<style>
  .admin-layout {
    display: grid;
    grid-template-columns: 220px 1fr;
    gap: 18px;
  }
  .admin-main {
    padding: 16px;
  }
  .user-table {
    table-layout: fixed;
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
    width: 100px;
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
</style>
