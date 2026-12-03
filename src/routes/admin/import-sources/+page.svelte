<script lang="ts">
  import { enhance } from "$app/forms";
  import AdminNav from "$lib/components/AdminNav.svelte";
  import type { PageData, ActionData } from "./$types";

  let { data, form }: { data: PageData; form: ActionData } = $props();
  const m = $derived(data.messages);
  let saveState = $state<"idle" | "loading" | "success" | "error">("idle");
  let networkError = $state(false);
</script>

<svelte:head><title>{m.importSources} - {m.appName}</title></svelte:head>
<main class="page admin-layout">
  <AdminNav messages={m} current="importSources" />
  <section class="panel admin-main">
    <h1>{m.importSources}</h1>
    <p id="annotation-root-help" class="page-description">{m.annotationRootDirectoryHelp}</p>
    <form
      method="post"
      action="?/save"
      aria-busy={saveState === "loading"}
      use:enhance={({ cancel }) => {
        if (saveState === "loading") {
          cancel();
          return;
        }
        saveState = "loading";
        networkError = false;
        return async ({ result, update }) => {
          if (result.type === "error") {
            networkError = true;
            saveState = "error";
            return;
          }
          try {
            await update({ reset: false });
            saveState = result.type === "failure" ? "error" : "success";
          } catch {
            networkError = true;
            saveState = "error";
          }
        };
      }}
    >
      <label for="annotation-root-directory" class="field">
        <span>{m.annotationRootDirectory}</span>
        <input
          id="annotation-root-directory"
          name="annotationRootDirectory"
          value={data.annotationRootDirectory}
          placeholder="/data/textbook-annotation"
          aria-describedby="annotation-root-help"
        />
      </label>
      <button type="submit" class="primary" disabled={saveState === "loading"}
        >{m.save}</button
      >
    </form>
    {#if networkError || form?.message}
      <p
        role="status"
        class:error={networkError || !(form && "ok" in form && form.ok)}
      >
        {networkError ? m.saveFailed : form?.message}
      </p>
    {/if}
    {#if data.directoryUnavailable}<p role="status" class="error">
        {m.invalidCandidateDirectory}
      </p>{/if}
    <ul aria-label={m.importSources}>
      {#each data.sources as source (source.id)}<li>{source.name}</li>
      {:else}<li>{m.noAnnotationSourceDirectory}</li>{/each}
    </ul>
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
  form {
    display: grid;
    gap: 10px;
    margin-block: 18px;
  }
  button {
    justify-self: start;
  }
  ul {
    padding-left: 22px;
  }
  li {
    padding-block: 6px;
    overflow-wrap: anywhere;
  }
  .error {
    color: #b91c1c;
  }
  @media (max-width: 860px) {
    .admin-layout {
      grid-template-columns: 1fr;
    }
  }
</style>
