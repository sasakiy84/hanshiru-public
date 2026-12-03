<script lang="ts">
  import { enhance } from "$app/forms";
  import { beforeNavigate } from "$app/navigation";
  import { onMount, tick, untrack } from "svelte";
  import type { SubmitFunction } from "@sveltejs/kit";
  import AdminFormGrid from "$lib/components/AdminFormGrid.svelte";
  import AdminNav from "$lib/components/AdminNav.svelte";
  import {
    createCategorySettingsDraft,
    moveCategorySetting,
    type CategorySettingsDraft,
  } from "$lib/category-settings";
  import { isRecord } from "$lib/annotation/annotation-payload";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
  const m = $derived(data.messages);
  const initial = untrack(() =>
    createCategorySettingsDraft(data.categories, data.aliases),
  );
  let draft = $state(initial);
  let baseline = $state(JSON.stringify(initial));
  let baseFingerprint = $state(untrack(() => data.fingerprint));
  let saveState = $state<"idle" | "loading" | "success" | "error">("idle");
  let saveMessage = $state("");
  let ready = $state(false);
  onMount(() => {
    ready = true;
  });
  const locked = $derived(!ready || saveState === "loading");
  const dirty = $derived(JSON.stringify(draft) !== baseline);

  beforeNavigate((navigation) => {
    if (
      dirty &&
      navigation.type !== "leave" &&
      !window.confirm(m.discardCategorySettingsConfirm)
    )
      navigation.cancel();
  });

  function beforeUnload(event: BeforeUnloadEvent): void {
    if (!dirty) return;
    event.preventDefault();
    event.returnValue = "";
  }

  function clearSaveMessage(): void {
    if (saveState === "loading") return;
    saveState = "idle";
    saveMessage = "";
  }

  function move(
    kind: "categories" | "aliases",
    index: number,
    direction: -1 | 1,
    button: HTMLButtonElement,
  ): void {
    if (saveState === "loading") return;
    if (kind === "categories")
      draft.categories = moveCategorySetting(
        draft.categories,
        index,
        direction,
      );
    else draft.aliases = moveCategorySetting(draft.aliases, index, direction);
    clearSaveMessage();
    void tick().then(() => {
      const target = button.disabled
        ? button.parentElement?.querySelector<HTMLButtonElement>(
            "button:not(:disabled)",
          )
        : button;
      target?.focus();
    });
  }

  function orderedCategories(
    ids: string[],
  ): CategorySettingsDraft["categories"] {
    return [
      ...ids.flatMap((id) =>
        draft.categories.filter((category) => category.id === id),
      ),
      ...draft.categories.filter((category) => !ids.includes(category.id)),
    ];
  }

  const submitSettings: SubmitFunction = ({ cancel }) => {
    if (saveState === "loading" || !dirty) {
      cancel();
      return;
    }
    saveState = "loading";
    saveMessage = "";
    return async ({ result, update }) => {
      try {
        if (result.type === "success") {
          await update({ reset: false });
          draft = createCategorySettingsDraft(data.categories, data.aliases);
          baseline = JSON.stringify(draft);
          baseFingerprint = data.fingerprint;
          saveState = "success";
          saveMessage = m.saveSucceeded;
        } else {
          saveState = "error";
          saveMessage =
            result.type === "failure" &&
            isRecord(result.data) &&
            typeof result.data.message === "string"
              ? result.data.message
              : m.saveFailed;
        }
      } catch {
        saveState = "error";
        saveMessage = m.saveFailed;
      }
    };
  };
</script>

<svelte:head><title>{m.categories} - {m.appName}</title></svelte:head>
<svelte:window onbeforeunload={beforeUnload} />

{#snippet orderButtons(
  kind: "categories" | "aliases",
  index: number,
  name: string,
)}
  <div class="order-buttons">
    <button
      type="button"
      aria-label={`${name || m.uncategorized} ${m.moveUp}`}
      disabled={locked || index === 0}
      onclick={(event) => move(kind, index, -1, event.currentTarget)}>↑</button
    >
    <button
      type="button"
      aria-label={`${name || m.uncategorized} ${m.moveDown}`}
      disabled={locked || index === draft[kind].length - 1}
      onclick={(event) => move(kind, index, 1, event.currentTarget)}>↓</button
    >
  </div>
{/snippet}

<main class="page admin-layout">
  <AdminNav messages={m} current="categories" />
  <section class="panel admin-main" oninput={clearSaveMessage}>
    <h1>{m.categories}</h1>
    <p class="page-description">{m.categoriesPageDescription}</p>
    <form
      id="category-settings"
      method="post"
      action="?/save"
      class="save-bar"
      use:enhance={submitSettings}
      aria-busy={saveState === "loading"}
    >
      <input
        type="hidden"
        name="settings"
        value={JSON.stringify({ ...draft, baseFingerprint })}
      />
      <button class="primary" type="submit" disabled={!dirty || locked}>
        {saveState === "loading" ? m.savingCategorySettings : m.save}
      </button>
      <p role="status" aria-live="polite" class:error={saveState === "error"}>
        {saveMessage}
      </p>
    </form>

    <AdminFormGrid
      action="?/create"
      submitLabel={m.create}
      submitDisabled={locked}
    >
      <label class="field"
        ><span>{m.categoryName}</span><input name="name" required /></label
      >
      <label class="field"
        ><span>{m.color}</span><input
          name="colorMain"
          type="color"
          value="#0f766e"
        /></label
      >
      <label class="field wide"
        ><span>{m.description}</span><textarea name="descriptionMarkdown"
        ></textarea></label
      >
    </AdminFormGrid>

    <div class="table-scroll">
      <table class="table category-table" aria-label={m.categories}>
        <colgroup
          ><col class="name-column" /><col class="color-column" /><col /><col
            class="sort-column"
          /><col class="selectable-column" /></colgroup
        >
        <thead
          ><tr
            ><th>{m.categoryName}</th><th>{m.color}</th><th>{m.description}</th
            ><th>{m.sortOrder}</th><th>{m.selectable}</th></tr
          ></thead
        >
        <tbody>
          {#each draft.categories as category, index (category.id)}
            <tr>
              <td
                ><input
                  form="category-settings"
                  bind:value={category.name}
                  required={category.isSelectable}
                  disabled={locked}
                  aria-label={m.categoryName}
                /></td
              >
              <td class="color-cell">
                <span class="swatch" style:background={category.colorMain}
                ></span>
                <input
                  form="category-settings"
                  type="color"
                  value={category.colorMain}
                  oninput={(event) =>
                    (category.colorMain = event.currentTarget.value)}
                  disabled={locked}
                  aria-label={`${category.name || m.uncategorized} ${m.color}`}
                />
              </td>
              <td
                ><textarea
                  form="category-settings"
                  bind:value={category.descriptionMarkdown}
                  disabled={locked}
                  aria-label={`${category.name || m.uncategorized} ${m.description}`}
                ></textarea></td
              >
              <td>{@render orderButtons("categories", index, category.name)}</td
              >
              <td class="checkbox-cell"
                ><input
                  form="category-settings"
                  type="checkbox"
                  bind:checked={category.isSelectable}
                  disabled={locked}
                  aria-label={`${category.name || m.uncategorized} ${m.selectable}`}
                /></td
              >
            </tr>
          {/each}
        </tbody>
      </table>
    </div>

    <h2>{m.aliases}</h2>
    <p class="section-description">{m.aliasesSectionDescription}</p>
    <AdminFormGrid
      action="?/createAlias"
      submitLabel={m.create}
      submitDisabled={locked}
    >
      <label class="field"
        ><span>{m.aliasName}</span><input name="name" required /></label
      >
      <fieldset class="wide alias-members">
        <legend>{m.categories}</legend>
        {#each draft.categories.filter((category) => category.isSelectable) as category (category.id)}
          <label
            ><input type="checkbox" name="categoryIds" value={category.id} />
            {category.name}</label
          >
        {/each}
      </fieldset>
      <label class="field wide"
        ><span>{m.description}</span><textarea name="descriptionMarkdown"
        ></textarea></label
      >
    </AdminFormGrid>
    <div class="table-scroll">
      <table class="table alias-table" aria-label={m.aliases}>
        <colgroup
          ><col class="name-column" /><col class="members-column" /><col /><col
            class="sort-column"
          /><col class="selectable-column" /></colgroup
        >
        <thead
          ><tr
            ><th>{m.aliasName}</th><th>{m.categories}</th><th
              >{m.description}</th
            ><th>{m.sortOrder}</th><th>{m.selectable}</th></tr
          ></thead
        >
        <tbody>
          {#each draft.aliases as alias, index (alias.id)}
            <tr>
              <td
                ><input
                  form="category-settings"
                  bind:value={alias.name}
                  required
                  disabled={locked}
                  aria-label={m.aliasName}
                /></td
              >
              <td>
                <fieldset class="alias-members compact" disabled={locked}>
                  <legend>{m.categories}</legend>
                  {#each orderedCategories(alias.categoryIds) as category (category.id)}
                    <label
                      ><input
                        form="category-settings"
                        type="checkbox"
                        value={category.id}
                        bind:group={alias.categoryIds}
                      />
                      {category.name || m.uncategorized}</label
                    >
                  {/each}
                </fieldset>
              </td>
              <td
                ><textarea
                  form="category-settings"
                  bind:value={alias.descriptionMarkdown}
                  disabled={locked}
                  aria-label={`${alias.name} ${m.description}`}></textarea></td
              >
              <td>{@render orderButtons("aliases", index, alias.name)}</td>
              <td class="checkbox-cell"
                ><input
                  form="category-settings"
                  type="checkbox"
                  bind:checked={alias.isSelectable}
                  disabled={locked}
                  aria-label={`${alias.name} ${m.selectable}`}
                /></td
              >
            </tr>
          {/each}
        </tbody>
      </table>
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
    min-width: 0;
  }
  .save-bar {
    position: sticky;
    top: 0;
    z-index: 2;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px;
    padding: 10px 0;
    margin-bottom: 12px;
    background: #fff;
    border-bottom: 1px solid #d8dee8;
  }
  .save-bar p {
    margin: 0;
  }
  .save-bar .error {
    color: #b91c1c;
  }
  .table-scroll {
    overflow-x: auto;
    max-width: 100%;
  }
  .category-table,
  .alias-table {
    table-layout: fixed;
    min-width: 740px;
  }
  .name-column {
    width: 160px;
  }
  .color-column {
    width: 90px;
  }
  .members-column {
    width: 220px;
  }
  .sort-column {
    width: 94px;
  }
  .selectable-column {
    width: 86px;
  }
  .category-table input:not([type="checkbox"]),
  .category-table textarea,
  .alias-table input:not([type="checkbox"]),
  .alias-table textarea {
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    border: 1px solid #aab4c2;
    border-radius: 6px;
    padding: 7px 9px;
    background: #fff;
  }
  .category-table textarea,
  .alias-table textarea {
    min-height: 42px;
    resize: vertical;
  }
  .category-table input[type="color"] {
    width: 34px;
    height: 28px;
    padding: 2px;
  }
  .color-cell {
    white-space: nowrap;
  }
  .swatch {
    display: inline-block;
    width: 16px;
    height: 16px;
    margin-right: 6px;
    border: 1px solid #aab4c2;
    vertical-align: middle;
  }
  .checkbox-cell {
    text-align: center;
    vertical-align: middle;
  }
  .checkbox-cell input {
    display: inline-grid;
  }
  .order-buttons {
    display: flex;
    gap: 4px;
  }
  .order-buttons button {
    min-width: 32px;
    padding: 6px;
    scroll-margin-top: 80px;
  }
  .alias-members {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    border: 1px solid #d8dee8;
    border-radius: 8px;
    padding: 12px;
  }
  .alias-members.compact {
    margin: 0;
    padding: 8px;
    gap: 8px;
  }
</style>
