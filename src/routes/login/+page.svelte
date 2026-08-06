<script lang="ts">
  import type { ActionData, PageData } from "./$types";

  let { data, form }: { data: PageData; form: ActionData } = $props();
  const m = $derived(data.messages);
</script>

<svelte:head>
  <title>{m.login} - {m.appName}</title>
</svelte:head>

<main class="page login-page">
  <form method="post" action="?/login" class="panel login-form">
    <h1>{m.login}</h1>
    {#if form?.message}
      <p class="error">{form.message}</p>
    {/if}
    <label class="field" for="login-id">
      <span>{m.loginId}</span>
      <input id="login-id" name="loginId" autocomplete="username" required />
    </label>
    <label class="field" for="password">
      <span>{m.password}</span>
      <input
        id="password"
        name="password"
        type="password"
        autocomplete="current-password"
        required
      />
    </label>
    <button type="submit" class="primary">{m.login}</button>
  </form>
</main>

<style>
  .login-page {
    display: grid;
    place-items: start center;
  }

  .login-form {
    display: grid;
    width: min(420px, 100%);
    gap: 16px;
    padding: 22px;
  }

  .error {
    color: #b91c1c;
  }
</style>
