<script lang="ts">
  import AdminNav from "$lib/components/AdminNav.svelte";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
  const m = $derived(data.messages);
</script>

<svelte:head>
  <title>{m.settings} - {m.appName}</title>
</svelte:head>

<main class="page admin-layout">
  <AdminNav messages={m} current="settings" />
  <section class="panel admin-main">
    <h1>{m.settings}</h1>
    <p class="page-description">{m.settingsPageDescription}</p>
    <form method="post" action="?/save" class="settings-form">
      <div class="field">
        <label for="metadata-base-url">{m.metadataBaseUrl}</label>
        <input
          id="metadata-base-url"
          name="metadata_base_url"
          value={data.settings.metadata_base_url}
          aria-describedby="metadata-base-url-help"
        />
        <p id="metadata-base-url-help" class="field-help">
          {m.metadataBaseUrlHelp}
        </p>
      </div>
      <div class="field">
        <label for="image-base-url">{m.imageBaseUrl}</label>
        <input
          id="image-base-url"
          name="image_base_url"
          value={data.settings.image_base_url}
          aria-describedby="image-base-url-help"
        />
        <p id="image-base-url-help" class="field-help">{m.imageBaseUrlHelp}</p>
      </div>
      <div class="field">
        <label for="image-path-template">{m.imagePathTemplate}</label>
        <input
          id="image-path-template"
          name="image_path_template"
          value={data.settings.image_path_template}
          aria-describedby="image-path-template-help"
        />
        <p id="image-path-template-help" class="field-help">
          {m.imagePathTemplateHelp}
        </p>
      </div>
      <div class="field">
        <label for="annotation-import-base-url"
          >{m.annotationImportBaseUrl}</label
        >
        <input
          id="annotation-import-base-url"
          name="annotation_import_base_url"
          value={data.settings.annotation_import_base_url}
          aria-describedby="annotation-import-base-url-help"
        />
        <p id="annotation-import-base-url-help" class="field-help">
          {m.annotationImportBaseUrlHelp}
        </p>
      </div>
      <section class="settings-section" aria-labelledby="vlm-relation-settings">
        <h2 id="vlm-relation-settings">{m.vlmRelationSettings}</h2>
        <div class="field">
          <label for="vlm-relation-base-url">{m.vlmRelationBaseUrl}</label>
          <input
            id="vlm-relation-base-url"
            name="vlm_relation_base_url"
            value={data.settings.vlm_relation_base_url}
            aria-describedby="vlm-relation-base-url-help"
          />
          <p id="vlm-relation-base-url-help" class="field-help">
            {m.vlmRelationBaseUrlHelp}
          </p>
        </div>
        <div class="field">
          <label for="vlm-relation-model">{m.vlmRelationModel}</label>
          <input
            id="vlm-relation-model"
            name="vlm_relation_model"
            value={data.settings.vlm_relation_model}
          />
        </div>
        <div class="settings-grid">
          <div class="field">
            <label for="vlm-relation-timeout-ms">{m.vlmRelationTimeoutMs}</label>
            <input
              id="vlm-relation-timeout-ms"
              name="vlm_relation_timeout_ms"
              inputmode="numeric"
              value={data.settings.vlm_relation_timeout_ms}
            />
          </div>
          <div class="field">
            <label for="vlm-relation-image-fetch-timeout-ms"
              >{m.vlmRelationImageFetchTimeoutMs}</label
            >
            <input
              id="vlm-relation-image-fetch-timeout-ms"
              name="vlm_relation_image_fetch_timeout_ms"
              inputmode="numeric"
              value={data.settings.vlm_relation_image_fetch_timeout_ms}
            />
          </div>
          <div class="field">
            <label for="vlm-relation-image-max-bytes"
              >{m.vlmRelationImageMaxBytes}</label
            >
            <input
              id="vlm-relation-image-max-bytes"
              name="vlm_relation_image_max_bytes"
              inputmode="numeric"
              value={data.settings.vlm_relation_image_max_bytes}
            />
          </div>
        </div>
        <p class="field-help">{m.vlmRelationApiKeyHelp}</p>
      </section>
      <button class="primary" type="submit">{m.save}</button>
    </form>
    <form method="post" action="?/importMetadata" class="import-form">
      <button type="submit">{m.importMetadata}</button>
    </form>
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
  .settings-form {
    display: grid;
    gap: 14px;
    max-width: 680px;
  }
  .field-help {
    margin: 0;
    color: #64748b;
    font-size: 0.9rem;
    line-height: 1.45;
  }
  .settings-section {
    display: grid;
    gap: 14px;
    border-top: 1px solid #d8dee8;
    padding-top: 16px;
  }
  .settings-section h2 {
    margin: 0;
    font-size: 1rem;
  }
  .settings-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
  }
  .import-form {
    margin-top: 16px;
  }
  @media (max-width: 760px) {
    .settings-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
