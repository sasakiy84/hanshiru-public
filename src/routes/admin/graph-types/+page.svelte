<script lang="ts">
  import AdminFormGrid from "$lib/components/AdminFormGrid.svelte";
  import AdminNav from "$lib/components/AdminNav.svelte";
  import type { PageData } from "./$types";
  let { data }: { data: PageData } = $props();
  const m = $derived(data.messages);
</script>

<svelte:head>
  <title>{m.graphTypes} - {m.appName}</title>
</svelte:head>

<main class="page admin-layout">
  <AdminNav messages={m} current="graphTypes" />
  <section class="panel admin-main">
    <h1>{m.graphTypes}</h1>
    <p class="page-description">{m.graphTypesPageDescription}</p>

    <section class="graph-section">
      <h2>{m.relationTypes}</h2>
      <AdminFormGrid action="?/createRelationType" submitLabel={m.create}>
        <label class="field"
          ><span>{m.relationTypeName}</span><input
            name="name"
            required
          /></label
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
      <table class="table graph-type-table">
        <thead
          ><tr
            ><th>{m.relationTypeName}</th><th>{m.color}</th><th
              >{m.description}</th
            ><th>{m.sortOrder}</th><th>{m.selectable}</th><th></th></tr
          ></thead
        >
        <tbody>
          {#each data.relationTypes as relationType (relationType.id)}
            <tr>
              <td
                ><form
                  id={`relation-${relationType.id}`}
                  method="post"
                  action="?/updateRelationType"
                ></form>
                <input
                  form={`relation-${relationType.id}`}
                  type="hidden"
                  name="id"
                  value={relationType.id}
                /><input
                  form={`relation-${relationType.id}`}
                  name="name"
                  value={relationType.name}
                  required
                  aria-label={m.relationTypeName}
                /></td
              >
              <td class="color-cell"
                ><span class="swatch" style:background={relationType.colorMain}
                ></span><input
                  form={`relation-${relationType.id}`}
                  name="colorMain"
                  type="color"
                  value={relationType.colorMain}
                  aria-label={`${relationType.name} ${m.color}`}
                /></td
              >
              <td
                ><textarea
                  form={`relation-${relationType.id}`}
                  name="descriptionMarkdown"
                  aria-label={`${relationType.name} ${m.description}`}
                  >{relationType.descriptionMarkdown}</textarea
                ></td
              >
              <td
                ><input
                  form={`relation-${relationType.id}`}
                  name="sortOrder"
                  type="number"
                  value={relationType.sortOrder}
                  required
                  aria-label={`${relationType.name} ${m.sortOrder}`}
                /></td
              >
              <td class="checkbox-cell"
                ><input
                  form={`relation-${relationType.id}`}
                  name="isSelectable"
                  type="checkbox"
                  checked={relationType.isSelectable}
                  aria-label={`${relationType.name} ${m.selectable}`}
                /></td
              >
              <td
                ><button
                  form={`relation-${relationType.id}`}
                  class="primary"
                  type="submit">{m.update}</button
                ></td
              >
            </tr>
          {/each}
        </tbody>
      </table>
      <form method="post" action="?/updateRelationTypeColorDefaults" class="default-color-form">
        <label class="field"
          ><span>type なしの色</span><input
            name="untypedColorMain"
            type="color"
            value={data.relationTypeColorDefaults.untypedColorMain}
          /></label
        >
        <label class="field"
          ><span>未定義の複数 type 色</span><input
            name="unmatchedCompositeColorMain"
            type="color"
            value={data.relationTypeColorDefaults.unmatchedCompositeColorMain}
          /></label
        >
        <button class="primary" type="submit">{m.update}</button>
      </form>
      <AdminFormGrid action="?/createRelationTypeCompositeColor" submitLabel={m.create}>
        <fieldset class="type-checkbox-grid">
          <legend>複合色の relation type</legend>
          {#each data.relationTypes as relationType (relationType.id)}
            <label>
              <input name="typeIds" type="checkbox" value={relationType.id} />
              <span>{relationType.name}</span>
            </label>
          {/each}
        </fieldset>
        <label class="field"
          ><span>{m.color}</span><input
            name="colorMain"
            type="color"
            value="#475569"
          /></label
        >
      </AdminFormGrid>
      <table class="table graph-type-table">
        <thead
          ><tr
            ><th>複合 relation type</th><th>{m.color}</th><th>{m.sortOrder}</th
            ><th></th></tr
          ></thead
        >
        <tbody>
          {#each data.relationTypeCompositeColors as compositeColor (compositeColor.id)}
            <tr>
              <td
                ><form
                  id={`relation-composite-${compositeColor.id}`}
                  method="post"
                  action="?/updateRelationTypeCompositeColor"
                ></form>
                <input
                  form={`relation-composite-${compositeColor.id}`}
                  type="hidden"
                  name="id"
                  value={compositeColor.id}
                />
                <fieldset class="type-checkbox-grid compact">
                  {#each data.relationTypes as relationType (relationType.id)}
                    <label>
                      <input
                        form={`relation-composite-${compositeColor.id}`}
                        name="typeIds"
                        type="checkbox"
                        value={relationType.id}
                        checked={compositeColor.typeIds.includes(relationType.id)}
                      />
                      <span>{relationType.name}</span>
                    </label>
                  {/each}
                </fieldset></td
              >
              <td class="color-cell"
                ><span class="swatch" style:background={compositeColor.colorMain}
                ></span><input
                  form={`relation-composite-${compositeColor.id}`}
                  name="colorMain"
                  type="color"
                  value={compositeColor.colorMain}
                /></td
              >
              <td
                ><input
                  form={`relation-composite-${compositeColor.id}`}
                  name="sortOrder"
                  type="number"
                  value={compositeColor.sortOrder}
                  required
                /></td
              >
              <td
                ><button
                  form={`relation-composite-${compositeColor.id}`}
                  class="primary"
                  type="submit">{m.update}</button
                ></td
              >
            </tr>
          {/each}
        </tbody>
      </table>
    </section>

    <section class="graph-section">
      <h2>{m.groupTypes}</h2>
      <AdminFormGrid action="?/createGroupType" submitLabel={m.create}>
        <label class="field"
          ><span>{m.groupTypeName}</span><input name="name" required /></label
        >
        <label class="field"
          ><span>{m.color}</span><input
            name="colorMain"
            type="color"
            value="#2563eb"
          /></label
        >
        <label class="field wide"
          ><span>{m.description}</span><textarea name="descriptionMarkdown"
          ></textarea></label
        >
      </AdminFormGrid>
      <table class="table graph-type-table">
        <thead
          ><tr
            ><th>{m.groupTypeName}</th><th>{m.color}</th><th>{m.description}</th
            ><th>{m.sortOrder}</th><th>{m.selectable}</th><th></th></tr
          ></thead
        >
        <tbody>
          {#each data.groupTypes as groupType (groupType.id)}
            <tr>
              <td
                ><form
                  id={`group-${groupType.id}`}
                  method="post"
                  action="?/updateGroupType"
                ></form>
                <input
                  form={`group-${groupType.id}`}
                  type="hidden"
                  name="id"
                  value={groupType.id}
                /><input
                  form={`group-${groupType.id}`}
                  name="name"
                  value={groupType.name}
                  required
                  aria-label={m.groupTypeName}
                /></td
              >
              <td class="color-cell"
                ><span class="swatch" style:background={groupType.colorMain}
                ></span><input
                  form={`group-${groupType.id}`}
                  name="colorMain"
                  type="color"
                  value={groupType.colorMain}
                  aria-label={`${groupType.name} ${m.color}`}
                /></td
              >
              <td
                ><textarea
                  form={`group-${groupType.id}`}
                  name="descriptionMarkdown"
                  aria-label={`${groupType.name} ${m.description}`}
                  >{groupType.descriptionMarkdown}</textarea
                ></td
              >
              <td
                ><input
                  form={`group-${groupType.id}`}
                  name="sortOrder"
                  type="number"
                  value={groupType.sortOrder}
                  required
                  aria-label={`${groupType.name} ${m.sortOrder}`}
                /></td
              >
              <td class="checkbox-cell"
                ><input
                  form={`group-${groupType.id}`}
                  name="isSelectable"
                  type="checkbox"
                  checked={groupType.isSelectable}
                  aria-label={`${groupType.name} ${m.selectable}`}
                /></td
              >
              <td
                ><button
                  form={`group-${groupType.id}`}
                  class="primary"
                  type="submit">{m.update}</button
                ></td
              >
            </tr>
          {/each}
        </tbody>
      </table>
      <form method="post" action="?/updateGroupTypeColorDefaults" class="default-color-form">
        <label class="field"
          ><span>type なしの色</span><input
            name="untypedColorMain"
            type="color"
            value={data.groupTypeColorDefaults.untypedColorMain}
          /></label
        >
        <label class="field"
          ><span>未定義の複数 type 色</span><input
            name="unmatchedCompositeColorMain"
            type="color"
            value={data.groupTypeColorDefaults.unmatchedCompositeColorMain}
          /></label
        >
        <button class="primary" type="submit">{m.update}</button>
      </form>
      <AdminFormGrid action="?/createGroupTypeCompositeColor" submitLabel={m.create}>
        <fieldset class="type-checkbox-grid">
          <legend>複合色の group type</legend>
          {#each data.groupTypes as groupType (groupType.id)}
            <label>
              <input name="typeIds" type="checkbox" value={groupType.id} />
              <span>{groupType.name}</span>
            </label>
          {/each}
        </fieldset>
        <label class="field"
          ><span>{m.color}</span><input
            name="colorMain"
            type="color"
            value="#475569"
          /></label
        >
      </AdminFormGrid>
      <table class="table graph-type-table">
        <thead
          ><tr
            ><th>複合 group type</th><th>{m.color}</th><th>{m.sortOrder}</th
            ><th></th></tr
          ></thead
        >
        <tbody>
          {#each data.groupTypeCompositeColors as compositeColor (compositeColor.id)}
            <tr>
              <td
                ><form
                  id={`group-composite-${compositeColor.id}`}
                  method="post"
                  action="?/updateGroupTypeCompositeColor"
                ></form>
                <input
                  form={`group-composite-${compositeColor.id}`}
                  type="hidden"
                  name="id"
                  value={compositeColor.id}
                />
                <fieldset class="type-checkbox-grid compact">
                  {#each data.groupTypes as groupType (groupType.id)}
                    <label>
                      <input
                        form={`group-composite-${compositeColor.id}`}
                        name="typeIds"
                        type="checkbox"
                        value={groupType.id}
                        checked={compositeColor.typeIds.includes(groupType.id)}
                      />
                      <span>{groupType.name}</span>
                    </label>
                  {/each}
                </fieldset></td
              >
              <td class="color-cell"
                ><span class="swatch" style:background={compositeColor.colorMain}
                ></span><input
                  form={`group-composite-${compositeColor.id}`}
                  name="colorMain"
                  type="color"
                  value={compositeColor.colorMain}
                /></td
              >
              <td
                ><input
                  form={`group-composite-${compositeColor.id}`}
                  name="sortOrder"
                  type="number"
                  value={compositeColor.sortOrder}
                  required
                /></td
              >
              <td
                ><button
                  form={`group-composite-${compositeColor.id}`}
                  class="primary"
                  type="submit">{m.update}</button
                ></td
              >
            </tr>
          {/each}
        </tbody>
      </table>
    </section>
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
  .graph-section {
    display: grid;
    gap: 12px;
    margin-top: 20px;
  }
  .graph-type-table {
    table-layout: fixed;
  }
  .graph-type-table input:not([type="checkbox"]),
  .graph-type-table textarea {
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    border: 1px solid #aab4c2;
    border-radius: 6px;
    padding: 7px 9px;
    background: #ffffff;
  }
  .graph-type-table textarea {
    min-height: 42px;
    resize: vertical;
  }
  .graph-type-table input[type="color"] {
    width: 42px;
    height: 28px;
    padding: 2px;
  }
  .default-color-form {
    display: flex;
    align-items: end;
    gap: 12px;
    flex-wrap: wrap;
  }
  .type-checkbox-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    gap: 8px 12px;
    margin: 0;
    padding: 10px;
    border: 1px solid #cbd5e1;
    border-radius: 6px;
    accent-color: #2563eb;
  }
  .type-checkbox-grid.compact {
    grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
    padding: 0;
    border: 0;
  }
  .type-checkbox-grid label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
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
</style>
