<script lang="ts">
  import { deserialize } from "$app/forms";
  import { resolve } from "$app/paths";
  import { tick, untrack } from "svelte";
  import type { ActionResult } from "@sveltejs/kit";
  import { isRecord } from "$lib/annotation/annotation-payload";
  import {
    hasMetadataImportChanges,
    metadataChangeStatuses,
    parseMetadataImportPreview,
  } from "$lib/metadata-import-preview";
  import type {
    MetadataDocumentField,
    MetadataImportPreview,
  } from "$lib/types/domain";
  import AdminNav from "$lib/components/AdminNav.svelte";
  import type { PageData, ActionData } from "./$types";

  let { data, form }: { data: PageData; form: ActionData } = $props();
  const m = $derived(data.messages);

  let metadataSource = $state(untrack(() => data.settings.metadata_base_url));
  let preview = $state.raw<MetadataImportPreview | null>(null);
  let reviewedSource = $state("");
  let previewStatus = $state<"idle" | "loading" | "success" | "error">("idle");
  let importStatus = $state<"idle" | "loading" | "success" | "error">("idle");
  let importMessage = $state<string | null>(null);
  let stalePreview = $state(false);
  let filter = $state("");
  let openFolders = $state<string[]>([]);
  const busy = $derived(
    previewStatus === "loading" || importStatus === "loading",
  );
  const visibleDocuments = $derived(
    preview?.documents.filter((document) =>
      document.folderName.includes(filter.trim()),
    ) ?? [],
  );
  const statusLabels = $derived({
    added: m.metadataAdded,
    updated: m.metadataUpdated,
    unchanged: m.metadataUnchanged,
    retained: m.metadataRetained,
  });
  const fieldLabels: Record<MetadataDocumentField, string> = $derived({
    title: m.metadataFieldTitle,
    creator: m.metadataFieldCreator,
    repository: m.metadataFieldRepository,
    collectionName: m.metadataFieldCollectionName,
    documentType: m.metadataFieldDocumentType,
    thumbnailFileName: m.metadataFieldThumbnailFileName,
    pageCount: m.metadataFieldPageCount,
  });
  let importDialog: HTMLDialogElement;
  let cancelButton = $state<HTMLButtonElement>();
  let previewButton: HTMLButtonElement;
  let previewRequest = 0;

  async function postMetadataAction(
    action: "previewMetadata" | "importMetadata",
    body: FormData,
  ): Promise<ActionResult> {
    const response = await fetch(`${resolve("/admin/settings")}?/${action}`, {
      method: "POST",
      headers: { accept: "application/json", "x-sveltekit-action": "true" },
      body,
      signal: AbortSignal.timeout(30_000),
    });
    return deserialize(await response.text());
  }
  function actionMessage(result: ActionResult): string | null {
    const payload: unknown =
      result.type === "failure" || result.type === "success"
        ? result.data
        : null;
    return isRecord(payload) && typeof payload.message === "string"
      ? payload.message
      : null;
  }
  async function inspectMetadata(source: string): Promise<void> {
    if (busy) return;
    const request = ++previewRequest;
    previewStatus = "loading";
    importStatus = "idle";
    importMessage = null;
    const body = new FormData();
    body.set("metadata_base_url", source.trim());
    try {
      const result = await postMetadataAction("previewMetadata", body);
      if (request !== previewRequest) return;
      if (result.type !== "success") {
        previewStatus = "error";
        importMessage = actionMessage(result) ?? m.metadataPreviewFailed;
        return;
      }
      const payload: unknown = result.data;
      const parsed = isRecord(payload)
        ? parseMetadataImportPreview(payload.preview)
        : null;
      if (
        !isRecord(payload) ||
        payload.source !== source.trim() ||
        parsed === null
      ) {
        previewStatus = "error";
        importMessage = m.metadataPreviewFailed;
        return;
      }
      preview = parsed;
      reviewedSource = source.trim();
      stalePreview = false;
      filter = "";
      openFolders = [];
      previewStatus = "success";
      await tick();
      if (request !== previewRequest) return;
      if (!importDialog.open) {
        importDialog.showModal();
        cancelButton?.focus();
      }
    } catch {
      if (request !== previewRequest) return;
      previewStatus = "error";
      importMessage = m.metadataPreviewFailed;
    }
  }
  async function confirmMetadataImport(): Promise<void> {
    if (
      busy ||
      preview === null ||
      stalePreview ||
      !hasMetadataImportChanges(preview)
    )
      return;
    importStatus = "loading";
    importMessage = null;
    const body = new FormData();
    body.set("metadata_base_url", reviewedSource);
    body.set("previewFingerprint", preview.fingerprint);
    try {
      const result = await postMetadataAction("importMetadata", body);
      if (result.type === "failure" && result.status === 409)
        stalePreview = true;
      const payload: unknown = result.type === "success" ? result.data : null;
      if (
        !isRecord(payload) ||
        payload.ok !== true ||
        typeof payload.message !== "string"
      ) {
        importStatus = "error";
        importMessage = actionMessage(result) ?? m.metadataImportFailed;
        return;
      }
      importMessage = payload.message;
      importStatus = "success";
      importDialog.close();
      preview = null;
      await tick();
      previewButton.focus();
    } catch {
      importStatus = "error";
      importMessage = m.metadataImportFailed;
    }
  }
  async function closeMetadataPreview(): Promise<void> {
    if (importStatus === "loading") return;
    previewRequest += 1;
    previewStatus = "idle";
    importStatus = "idle";
    importMessage = null;
    importDialog.close();
    preview = null;
    await tick();
    previewButton.focus();
  }
  function toggleFolder(folderName: string, open: boolean): void {
    openFolders = [
      ...openFolders.filter((folder) => folder !== folderName),
      ...(open ? [folderName] : []),
    ];
  }
  function displayValue(value: string | number | null): string {
    return value === null
      ? "—"
      : value === ""
        ? m.metadataEmpty
        : String(value);
  }
</script>

<svelte:head>
  <title>{m.settings} - {m.appName}</title>
</svelte:head>

<main class="page admin-layout">
  <AdminNav messages={m} current="settings" />
  <section class="panel admin-main">
    <h1>{m.settings}</h1>
    <p class="page-description">{m.settingsPageDescription}</p>
    {#if form?.message}
      <p
        role="status"
        class="action-message"
        class:action-error={!("ok" in form && form.ok)}
      >
        {form.message}
      </p>
    {/if}
    <form method="post" action="?/save" class="settings-form">
      <div class="field">
        <label for="image-root-directory">{m.imageRootDirectory}</label>
        <input
          id="image-root-directory"
          name="image_root_directory"
          value={data.settings.image_root_directory}
          aria-describedby="image-root-directory-help"
        />
        <p id="image-root-directory-help" class="field-help">
          {m.imageRootDirectoryHelp}
        </p>
      </div>
      <div class="field">
        <label for="metadata-base-url">{m.metadataBaseUrl}</label>
        <input
          id="metadata-base-url"
          name="metadata_base_url"
          bind:value={metadataSource}
          disabled={busy}
          aria-describedby="metadata-base-url-help"
        />
        <p id="metadata-base-url-help" class="field-help">
          {m.metadataBaseUrlHelp}
        </p>
        <button
          class="metadata-preview-button"
          type="button"
          bind:this={previewButton}
          disabled={busy}
          onclick={() => void inspectMetadata(metadataSource)}
          >{m.importMetadata}</button
        >
        <p
          role="status"
          aria-live="polite"
          class="import-feedback"
          class:action-error={previewStatus === "error" ||
            importStatus === "error"}
        >
          {#if previewStatus === "loading"}{m.metadataPreviewLoading}{:else if importStatus === "success" || preview === null}{importMessage ??
              ""}{/if}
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
            <label for="vlm-relation-timeout-ms">{m.vlmRelationTimeoutMs}</label
            >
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
      <button class="primary" type="submit" disabled={busy}>{m.save}</button>
    </form>
  </section>
</main>

<dialog
  bind:this={importDialog}
  class="metadata-dialog"
  aria-labelledby="metadata-preview-title"
  aria-describedby="metadata-preview-help"
  oncancel={(event) => {
    event.preventDefault();
    closeMetadataPreview();
  }}
>
  <div class="dialog-heading">
    <h2 id="metadata-preview-title">{m.metadataPreviewTitle}</h2>
    <p id="metadata-preview-help">{m.metadataPreviewHelp}</p>
    <p class="metadata-source">
      {m.metadataBaseUrl}: <code>{reviewedSource}</code>
    </p>
  </div>
  {#if preview !== null}
    <div class="dialog-content" aria-busy={busy}>
      <div class="table-scroll">
        <table class="change-counts" aria-label={m.metadataPreviewTitle}>
          <thead
            ><tr
              ><th scope="col"></th>{#each metadataChangeStatuses as status (status)}<th
                  scope="col">{statusLabels[status]}</th
                >{/each}</tr
            ></thead
          >
          <tbody
            >{#each ["documents", "pages"] as kind (kind)}<tr
                ><th scope="row"
                  >{kind === "documents"
                    ? m.metadataDocuments
                    : m.metadataPages}</th
                >{#each metadataChangeStatuses as status (status)}<td
                    >{(kind === "documents"
                      ? preview.counts.documents
                      : preview.counts.pages)[status].toLocaleString()}</td
                  >{/each}</tr
              >{/each}</tbody
          >
        </table>
      </div>
      <p class="field-help">{m.metadataRetainedHelp}</p>
      {#if !hasMetadataImportChanges(preview)}<p>{m.metadataNoChanges}</p>{/if}
      <label class="field"
        ><span>{m.metadataFilter}</span><input
          type="search"
          bind:value={filter}
        /></label
      >
      <div class="document-changes">
        {#each visibleDocuments as document (document.folderName)}
          <details
            open={openFolders.includes(document.folderName)}
            ontoggle={(event) =>
              toggleFolder(document.folderName, event.currentTarget.open)}
          >
            <summary
              ><span class="folder-name">{document.folderName}</span>
              <span class="change-status">{statusLabels[document.status]}</span>
              <span class="page-change-counts"
                >{m.metadataPages}: {m.metadataAdded}
                {document.pages.filter((page) => page.status === "added")
                  .length} / {m.metadataUpdated}
                {document.pages.filter((page) => page.status === "updated")
                  .length} / {m.metadataRetained}
                {document.pages.filter((page) => page.status === "retained")
                  .length}</span
              >
            </summary>
            {#if openFolders.includes(document.folderName)}
              {#if document.fields.length > 0}<h3>{m.metadataFields}</h3>
                <div class="table-scroll">
                  <table
                    aria-label={`${document.folderName} ${m.metadataFields}`}
                  >
                    <thead
                      ><tr
                        ><th scope="col">{m.metadataFieldName}</th><th
                          scope="col">{m.metadataBefore}</th
                        ><th scope="col">{m.metadataAfter}</th></tr
                      ></thead
                    >
                    <tbody
                      >{#each document.fields as change (change.field)}<tr
                          ><th scope="row">{fieldLabels[change.field]}</th><td
                            >{displayValue(change.before)}</td
                          ><td>{displayValue(change.after)}</td></tr
                        >{/each}</tbody
                    >
                  </table>
                </div>{/if}
              {#if document.pages.length > 0}<h3>{m.metadataPageChanges}</h3>
                <div class="table-scroll">
                  <table
                    aria-label={`${document.folderName} ${m.metadataPageChanges}`}
                  >
                    <thead
                      ><tr
                        ><th scope="col">{m.metadataFileName}</th><th
                          scope="col">{m.metadataChangeType}</th
                        ><th scope="col">{m.metadataBefore}</th><th scope="col"
                          >{m.metadataAfter}</th
                        ></tr
                      ></thead
                    >
                    <tbody
                      >{#each document.pages as page (page.fileName)}<tr
                          ><th scope="row">{page.fileName}</th><td
                            >{statusLabels[page.status]}</td
                          ><td>{displayValue(page.beforeOrder)}</td><td
                            >{page.afterOrder}</td
                          ></tr
                        >{/each}</tbody
                    >
                  </table>
                </div>{/if}
              {#if document.fields.length === 0 && document.pages.length === 0}<p
                >
                  {m.metadataNoChanges}
                </p>{/if}
            {/if}
          </details>
        {:else}<p>{m.metadataNoMatches}</p>{/each}
      </div>
    </div>
    <div class="dialog-footer">
      <p
        role="status"
        aria-live="polite"
        class:action-error={importStatus === "error" ||
          previewStatus === "error"}
      >
        {busy
          ? importStatus === "loading"
            ? m.metadataImportLoading
            : m.metadataPreviewLoading
          : (importMessage ?? "")}
      </p>
      <div class="dialog-actions">
        <button
          type="button"
          bind:this={cancelButton}
          disabled={importStatus === "loading"}
          onclick={closeMetadataPreview}>{m.cancel}</button
        >
        <button
          type="button"
          disabled={busy}
          onclick={() => void inspectMetadata(reviewedSource)}
          >{m.metadataRecheck}</button
        >
        <button
          type="button"
          class="primary"
          disabled={busy || stalePreview || !hasMetadataImportChanges(preview)}
          onclick={() => void confirmMetadataImport()}
          >{m.metadataConfirmImport}</button
        >
      </div>
    </div>
  {/if}
</dialog>

<style>
  .action-message {
    margin: 0 0 16px;
  }
  .action-error {
    color: #b91c1c;
  }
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
  .metadata-preview-button {
    justify-self: start;
  }
  .import-feedback {
    margin: 0;
  }
  .import-feedback:empty {
    display: none;
  }
  .metadata-dialog {
    width: min(1080px, calc(100vw - 32px));
    max-height: calc(100dvh - 32px);
    border: 1px solid #cbd5e1;
    border-radius: 10px;
    padding: 0;
    overflow: hidden;
  }
  .metadata-dialog::backdrop {
    background: rgb(15 23 42 / 45%);
  }
  .metadata-dialog[open] {
    display: flex;
    flex-direction: column;
  }
  .dialog-heading,
  .dialog-footer {
    padding: 16px 20px;
    flex: 0 0 auto;
  }
  .dialog-heading {
    border-bottom: 1px solid #d8dee8;
  }
  .dialog-heading h2 {
    margin: 0 0 8px;
    font-size: 1.25rem;
  }
  .dialog-heading p {
    margin: 6px 0 0;
  }
  .metadata-source {
    overflow-wrap: anywhere;
  }
  .dialog-content {
    padding: 16px 20px;
    overflow-y: auto;
    min-height: 0;
    display: grid;
    gap: 14px;
  }
  .table-scroll {
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  th,
  td {
    padding: 8px;
    text-align: left;
    border-bottom: 1px solid #e2e8f0;
    overflow-wrap: anywhere;
  }
  th {
    font-weight: 600;
  }
  .change-counts {
    min-width: 420px;
  }
  details {
    padding-block: 10px;
    border-bottom: 1px solid #e2e8f0;
  }
  summary {
    cursor: pointer;
    overflow-wrap: anywhere;
  }
  .folder-name {
    font-weight: 600;
  }
  .change-status {
    display: inline-block;
    margin-inline: 6px;
    padding: 2px 6px;
    background: #eef2f7;
    border: 1px solid #cbd5e1;
    border-radius: 4px;
  }
  .page-change-counts {
    display: block;
    margin-top: 5px;
    color: #64748b;
    font-size: 0.9rem;
  }
  details h3 {
    margin: 14px 0 4px;
    font-size: 1rem;
  }
  .dialog-footer {
    border-top: 1px solid #d8dee8;
  }
  .dialog-footer p {
    margin: 0;
  }
  .dialog-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 10px;
  }
  @media (max-width: 860px) {
    .admin-layout {
      grid-template-columns: minmax(0, 1fr);
    }
    .admin-main {
      min-width: 0;
    }
  }

  @media (max-width: 560px) {
    .change-counts {
      min-width: 0;
      font-size: 0.85rem;
    }
    .change-counts th,
    .change-counts td {
      padding: 6px;
    }
    .dialog-actions {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .dialog-actions .primary {
      grid-column: 1 / -1;
    }
  }
  @media (max-width: 760px) {
    .settings-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
