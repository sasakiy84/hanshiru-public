<script lang="ts">
  import PasswordDialog from "$lib/components/PasswordDialog.svelte";
  import type { PageData } from "./$types";
  let { data }: { data: PageData } = $props();
  const m = $derived(data.messages);
  let passwordDialogOpen = $state(false);
</script>

<svelte:head><title>{m.account} - {m.appName}</title></svelte:head>
<main class="page">
  <section class="panel account-panel">
    <h1>{m.account}</h1>
    <dl>
      <dt>{m.loginId}</dt>
      <dd>{data.user.loginId}</dd>
      <dt>{m.displayName}</dt>
      <dd>{data.user.displayName}</dd>
    </dl>
    <button type="button" onclick={() => (passwordDialogOpen = true)}
      >{m.regeneratePassword}</button
    >
  </section>
</main>
{#if passwordDialogOpen}
  <PasswordDialog
    target={{ userId: data.user.id, loginId: data.user.loginId }}
    isSelf={true}
    messages={m}
    onclose={() => (passwordDialogOpen = false)}
  />
{/if}

<style>
  .account-panel {
    max-width: 560px;
    padding: 20px;
  }
  dl {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 12px 24px;
    margin: 0 0 24px;
  }
  dt {
    color: #64748b;
  }
  dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
</style>
