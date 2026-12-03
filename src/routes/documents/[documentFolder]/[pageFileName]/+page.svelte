<script lang="ts">
  import { parseAnnotationPreviewResponse } from "$lib/annotation/save-response";
  import { categoriesWithCandidateLabels } from "$lib/annotation/candidate-labels";
  import { resolveDocumentPreviewSelection } from "$lib/annotation/preview-selection";
  import { replaceState } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import { tick, type Snippet } from "svelte";
  import AnnotationCanvas from "$lib/components/AnnotationCanvas.svelte";
  import AnnotationPageSidebarNavigation from "$lib/components/AnnotationPageSidebarNavigation.svelte";
  import type {
    AnnotationDocument,
    AnnotationRelation,
    AdminPreviewOption,
  } from "$lib/types/domain";
  import type { PageData } from "./$types";

  type PreviewResponse = {
    documentState: AnnotationDocument;
    selectedTarget: string;
    selectedTask: { taskId: string; taskPageId: string } | null;
    relations: AnnotationRelation[];
  };

  let { data }: { data: PageData } = $props();
  const m = $derived(data.messages);
  const previewOptions = $derived(
    data.options.map((option) => ({
      value:
        option.kind === "import_candidate"
          ? `import-source:${option.importSourceId}`
          : `task-page:${option.taskPageId}`,
      label: option.label,
    })),
  );
  const previewStorageKey = $derived(
    `hanshiru.documents.previewTarget.${data.document.folderName}`,
  );
  let selectedTarget = $state("");
  let preferredTarget = $state("");
  let loadedPreviewDocumentState = $state.raw<AnnotationDocument | null>(null);
  let selectedTask = $state.raw<PreviewResponse["selectedTask"]>(null);
  let relations = $state.raw<AnnotationRelation[]>([]);
  let previewVersion = $state(0);
  let previewStatus = $state<"idle" | "loading" | "success" | "error">("idle");
  let previewMessage = $state<string | null>(null);
  let loadedTarget = $state("");
  let previewRequestId = 0;
  let previewPicker = $state<HTMLSelectElement>();
  const previewDocumentState = $derived(
    loadedPreviewDocumentState ?? data.documentState,
  );

  $effect(() => {
    restorePreviewSelection(
      data.document.folderName,
      data.page.fileName,
      previewStorageKey,
      data.selectedTarget,
      data.options,
    );
  });

  function navigatePreview(direction: "previous" | "next"): void {
    const destination =
      direction === "previous" ? data.previousPage : data.nextPage;
    if (destination === null) return;
    const url = new URL(window.location.href);
    url.pathname = resolve("/documents/[documentFolder]/[pageFileName]", {
      documentFolder: data.document.folderName,
      pageFileName: destination.fileName,
    });
    if (preferredTarget !== "" || url.searchParams.has("target"))
      url.searchParams.set("target", preferredTarget);
    window.location.assign(url);
  }

  function restorePreviewSelection(
    documentFolder: string,
    pageFileName: string,
    storageKey: string,
    fallbackTarget: string,
    options: AdminPreviewOption[],
  ): void {
    const url = new URL(window.location.href);
    let storedTarget = "";
    try {
      storedTarget = window.localStorage.getItem(storageKey) ?? "";
    } catch {}
    const selection = resolveDocumentPreviewSelection(
      url.searchParams.has("target")
        ? (url.searchParams.get("target") ?? "")
        : storedTarget || fallbackTarget,
      options,
    );
    preferredTarget = selection.preference;
    selectedTarget = selection.target;
    loadedPreviewDocumentState = null;
    selectedTask = null;
    relations = [];
    loadedTarget = "";
    void loadPreviewDocumentState(
      documentFolder,
      pageFileName,
      selection.target,
      true,
      storageKey,
    );
  }

  async function loadPreviewDocumentState(
    documentFolder: string,
    pageFileName: string,
    target: string,
    restoringSelection: boolean,
    storageKey: string,
  ): Promise<void> {
    // preview target を API で読み込み、遅い古い response が新しい選択を上書きしないよう request id で捨てる。
    const requestId = previewRequestId + 1;
    previewRequestId = requestId;
    previewStatus = "loading";
    previewMessage = null;
    try {
      const response = await fetch(
        resolve("/documents/[documentFolder]/[pageFileName]/preview", {
          documentFolder,
          pageFileName,
        }),
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ target }),
        },
      );
      if (requestId !== previewRequestId) return;
      if (!response.ok)
        throw new Error(
          response.status === 404
            ? m.importSnapshotMissing
            : m.invalidImportPayload,
        );
      const body = parseAnnotationPreviewResponse(await response.json());
      if (body === null) throw new Error(m.invalidImportPayload);
      if (requestId !== previewRequestId) return;
      const restoreFocus = window.document.activeElement === previewPicker;
      const preference =
        restoringSelection && target === ""
          ? preferredTarget
          : body.selectedTask === null
            ? body.selectedTarget
            : `task:${body.selectedTask.taskId}`;
      preferredTarget = preference;
      try {
        if (preference === "") window.localStorage.removeItem(storageKey);
        else window.localStorage.setItem(storageKey, preference);
      } catch {}
      const url = new URL(window.location.href);
      if (
        preference !== "" ||
        !restoringSelection ||
        url.searchParams.has("target")
      )
        url.searchParams.set("target", preference);
      if (url.href !== window.location.href) {
        replaceState(
          resolve(
            `/documents/[documentFolder]/[pageFileName]?${url.searchParams.toString()}${url.hash}`,
            { documentFolder, pageFileName },
          ),
          page.state,
        );
      }
      selectedTarget = body.selectedTarget;
      loadedTarget = body.selectedTarget;
      loadedPreviewDocumentState = body.documentState;
      selectedTask = body.selectedTask;
      relations = body.relations;
      previewVersion += 1;
      previewStatus = "success";
      if (restoreFocus) {
        await tick();
        if (requestId === previewRequestId) previewPicker?.focus();
      }
    } catch (caught) {
      if (requestId !== previewRequestId) return;
      selectedTarget = loadedTarget;
      previewStatus = "error";
      previewMessage =
        caught instanceof Error && caught.message === m.importSnapshotMissing
          ? m.importSnapshotMissing
          : m.invalidImportPayload;
    }
  }
</script>

<svelte:head>
  <title
    >{m.page} {data.page.pageOrder} - {data.document.title} - {m.appName}</title
  >
</svelte:head>

<main class="annotation-workspace">
  {#snippet sidebarControls(textEditor: Snippet)}
    <AnnotationPageSidebarNavigation
      backTarget={{
        kind: "document",
        documentFolder: data.document.folderName,
      }}
      backLabel={data.document.title}
      pageNumber={data.page.pageOrder}
      totalPages={data.document.pageCount}
      fileName={data.page.fileName}
      hasPrevious={data.previousPage !== null}
      hasNext={data.nextPage !== null}
      messages={data.messages}
      onNavigate={navigatePreview}
    />
    {@render textEditor()}
    {#if previewOptions.length > 0}
      <div class="preview-picker" aria-busy={previewStatus === "loading"}>
        <label class="field">
          <span>{m.previewPayload}</span>
          <select
            name="target"
            bind:this={previewPicker}
            bind:value={selectedTarget}
            disabled={previewStatus === "idle"}
            onchange={(event) =>
              void loadPreviewDocumentState(
                data.document.folderName,
                data.page.fileName,
                event.currentTarget.value,
                false,
                previewStorageKey,
              )}
          >
            <option value="">{m.previewImageOnly}</option>
            {#each previewOptions as option (option.value)}
              <option value={option.value}>{option.label}</option>
            {/each}
          </select>
        </label>
      </div>
    {/if}
    {#if previewStatus === "loading" || previewMessage !== null}
      <p role="status" aria-live="polite">
        {previewStatus === "loading" ? m.previewLoading : previewMessage}
      </p>
    {/if}
  {/snippet}

  {#key `${data.page.fileName}:${previewVersion}`}
    <AnnotationCanvas
      taskId={selectedTask?.taskId}
      taskPageId={selectedTask?.taskPageId}
      document={previewDocumentState}
      categories={categoriesWithCandidateLabels(
        data.categories,
        previewDocumentState,
      )}
      relationTypes={data.relationTypes}
      groupTypes={data.groupTypes}
      relationTypeCompositeColors={data.relationTypeCompositeColors}
      groupTypeCompositeColors={data.groupTypeCompositeColors}
      relationTypeColorDefaults={data.relationTypeColorDefaults}
      groupTypeColorDefaults={data.groupTypeColorDefaults}
      {relations}
      workflowStatus="reviewed"
      readonly={true}
      allowPreviewGeometryEdit={true}
      saveUrl={null}
      messages={data.messages}
      onPageNavigate={navigatePreview}
      {sidebarControls}
    />
  {/key}
</main>

<style>
  .annotation-workspace {
    --annotation-editor-height: 100%;
    display: grid;
    grid-template-rows: minmax(0, 1fr);
    min-height: 0;
    min-width: 0;
    background: #f6f7f9;
  }
  .preview-picker,
  .field {
    box-sizing: border-box;
    min-width: 0;
    max-width: 100%;
  }
  .preview-picker {
    display: grid;
    gap: 8px;
  }
  .preview-picker select {
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    max-width: 100%;
  }
</style>
