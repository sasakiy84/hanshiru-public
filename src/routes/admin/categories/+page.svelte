<script lang="ts">
  import AdminFormGrid from "$lib/components/AdminFormGrid.svelte";
  import AdminNav from "$lib/components/AdminNav.svelte";
  import type { PageData } from "./$types";
  import type { AnnotationCategory } from "$lib/types/domain";

  let { data }: { data: PageData } = $props();
  const m = $derived(data.messages);

  function orderedCategories(categoryIds: string[]): AnnotationCategory[] {
    // 表示順の input は同じ FormData に入るため、現在の配列順から次の sortOrder 値を作る。
    const selected = categoryIds
      .map((categoryId: string) =>
        data.categories.find(
          (category: AnnotationCategory) => category.id === categoryId,
        ),
      )
      .filter(
        (
          category: AnnotationCategory | undefined,
        ): category is AnnotationCategory => category !== undefined,
      );
    const selectedIds = new Set(
      selected.map((category: AnnotationCategory) => category.id),
    );
    return [
      ...selected,
      ...data.categories.filter(
        (category: AnnotationCategory) => !selectedIds.has(category.id),
      ),
    ];
  }
</script>

<svelte:head>
  <title>{m.categories} - {m.appName}</title>
</svelte:head>

<main class="page admin-layout">
  <AdminNav messages={m} current="categories" />
  <section class="panel admin-main">
    <h1>{m.categories}</h1>
    <p class="page-description">{m.categoriesPageDescription}</p>
    <AdminFormGrid action="?/create" submitLabel={m.create}>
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

    <table class="table category-table">
      <colgroup>
        <col class="name-column" />
        <col class="color-column" />
        <col />
        <col class="sort-column" />
        <col class="selectable-column" />
        <col class="action-column" />
      </colgroup>
      <thead
        ><tr
          ><th>{m.categoryName}</th><th>{m.color}</th><th>{m.description}</th
          ><th>{m.sortOrder}</th><th>{m.selectable}</th><th></th></tr
        ></thead
      >
      <tbody>
        {#each data.categories as category (category.id)}
          <tr>
            <td>
              <form
                id={`category-${category.id}`}
                method="post"
                action="?/update"
              ></form>
              <input
                form={`category-${category.id}`}
                type="hidden"
                name="id"
                value={category.id}
              />
              <input
                form={`category-${category.id}`}
                name="name"
                value={category.name}
                required
                aria-label={m.categoryName}
              />
            </td>
            <td class="color-cell">
              <span class="swatch" style:background={category.colorMain}></span>
              <input
                form={`category-${category.id}`}
                name="colorMain"
                type="color"
                value={category.colorMain}
                aria-label={`${category.name} ${m.color}`}
              />
            </td>
            <td
              ><textarea
                form={`category-${category.id}`}
                name="descriptionMarkdown"
                aria-label={`${category.name} ${m.description}`}
                >{category.descriptionMarkdown}</textarea
              ></td
            >
            <td
              ><input
                form={`category-${category.id}`}
                name="sortOrder"
                type="number"
                value={category.sortOrder}
                required
                aria-label={`${category.name} ${m.sortOrder}`}
              /></td
            >
            <td class="checkbox-cell"
              ><input
                form={`category-${category.id}`}
                name="isSelectable"
                type="checkbox"
                checked={category.isSelectable}
                aria-label={`${category.name} ${m.selectable}`}
              /></td
            >
            <td
              ><button
                form={`category-${category.id}`}
                class="primary"
                type="submit">{m.update}</button
              ></td
            >
          </tr>
        {/each}
      </tbody>
    </table>

    <h2>{m.aliases}</h2>
    <p class="section-description">{m.aliasesSectionDescription}</p>
    <AdminFormGrid action="?/createAlias" submitLabel={m.create}>
      <label class="field"
        ><span>{m.aliasName}</span><input name="name" required /></label
      >
      <fieldset class="wide alias-members">
        <legend>{m.categories}</legend>
        {#each data.categories.filter((category) => category.isSelectable) as category (category.id)}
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
    <table class="table alias-table">
      <colgroup>
        <col class="name-column" />
        <col class="members-column" />
        <col />
        <col class="sort-column" />
        <col class="selectable-column" />
        <col class="action-column" />
      </colgroup>
      <thead
        ><tr
          ><th>{m.aliasName}</th><th>{m.categories}</th><th>{m.description}</th
          ><th>{m.sortOrder}</th><th>{m.selectable}</th><th></th></tr
        ></thead
      >
      <tbody>
        {#each data.aliases as alias (alias.id)}
          <tr>
            <td>
              <form
                id={`alias-${alias.id}`}
                method="post"
                action="?/updateAlias"
              ></form>
              <input
                form={`alias-${alias.id}`}
                type="hidden"
                name="id"
                value={alias.id}
              />
              <input
                form={`alias-${alias.id}`}
                name="name"
                value={alias.name}
                required
                aria-label={m.aliasName}
              />
            </td>
            <td>
              <fieldset class="alias-members compact">
                <legend>{m.categories}</legend>
                {#each orderedCategories(alias.categoryIds) as category (category.id)}
                  <label
                    ><input
                      form={`alias-${alias.id}`}
                      type="checkbox"
                      name="categoryIds"
                      value={category.id}
                      checked={alias.categoryIds.includes(category.id)}
                    />
                    {category.name}</label
                  >
                {/each}
              </fieldset>
            </td>
            <td
              ><textarea
                form={`alias-${alias.id}`}
                name="descriptionMarkdown"
                aria-label={`${alias.name} ${m.description}`}
                >{alias.descriptionMarkdown}</textarea
              ></td
            >
            <td
              ><input
                form={`alias-${alias.id}`}
                name="sortOrder"
                type="number"
                value={alias.sortOrder}
                required
                aria-label={`${alias.name} ${m.sortOrder}`}
              /></td
            >
            <td class="checkbox-cell"
              ><input
                form={`alias-${alias.id}`}
                name="isSelectable"
                type="checkbox"
                checked={alias.isSelectable}
                aria-label={`${alias.name} ${m.selectable}`}
              /></td
            >
            <td
              ><button form={`alias-${alias.id}`} class="primary" type="submit"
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
  .category-table,
  .alias-table {
    table-layout: fixed;
  }
  .name-column {
    width: 180px;
  }
  .color-column {
    width: 120px;
  }
  .members-column {
    width: 220px;
  }
  .sort-column {
    width: 100px;
  }
  .selectable-column {
    width: 86px;
  }
  .action-column {
    width: 100px;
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
    background: #ffffff;
  }
  .category-table textarea,
  .alias-table textarea {
    min-height: 42px;
    resize: vertical;
  }
  .category-table input[type="color"] {
    width: 42px;
    height: 28px;
    padding: 2px;
  }
  .color-cell {
    white-space: nowrap;
  }
  .swatch {
    display: inline-block;
    width: 18px;
    height: 18px;
    margin-right: 8px;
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
