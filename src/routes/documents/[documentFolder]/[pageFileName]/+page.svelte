<script lang="ts">
  import { resolve } from "$app/paths";
  import AnnotationCanvas from "$lib/components/AnnotationCanvas.svelte";
  import AnnotationPageSidebarNavigation from "$lib/components/AnnotationPageSidebarNavigation.svelte";
  import type { AnnotationDocument, AnnotationRelation } from "$lib/types/domain";
  import type { PageData } from "./$types";

  type PreviewResponse = {
    documentState: AnnotationDocument;
    selectedTarget: string;
    selectedTask: { taskId: string; taskPageId: string } | null;
    relations: AnnotationRelation[];
  };

  let { data }: { data: PageData } = $props();
  const m = $derived(data.messages);
  const previewStorageKey = $derived(
    `hanshiru.documents.previewTarget.${data.document.folderName}`,
  );
  let selectedTarget = $state("");
  let loadedPreviewDocumentState = $state.raw<AnnotationDocument | null>(null);
  let selectedTask = $state.raw<PreviewResponse["selectedTask"]>(null);
  let relations = $state.raw<AnnotationRelation[]>([]);
  let previewVersion = $state(0);
  let previewRequestId = 0;
  const previewDocumentState = $derived(
    loadedPreviewDocumentState ?? data.documentState,
  );

  $effect(() => {
    restorePreviewSelection(
      data.document.folderName,
      data.page.fileName,
      previewStorageKey,
      data.selectedTarget,
    );
  });

  function navigatePreview(direction: "previous" | "next"): void {
    // preview 画面の前後 page 移動では document folder を保ち、対象 page file だけ差し替える。
    const page = direction === "previous" ? data.previousPage : data.nextPage;
    if (page === null) return;
    window.location.assign(
      resolve("/documents/[documentFolder]/[pageFileName]", {
        documentFolder: data.document.folderName,
        pageFileName: page.fileName,
      }),
    );
  }

  function restorePreviewSelection(
    documentFolder: string,
    pageFileName: string,
    storageKey: string,
    fallbackTarget: string,
  ): void {
    // URL の target は共有リンク用に一度だけ反映し、その後は localStorage に移してページ送りで同じ preview を保つ。
    const url = new URL(window.location.href);
    const urlTarget = url.searchParams.get("target") ?? "";
    const storedTarget = window.localStorage.getItem(storageKey) ?? "";
    const target = urlTarget || storedTarget || fallbackTarget;
    selectedTarget = target;
    loadedPreviewDocumentState = null;
    selectedTask = null;
    relations = [];
    if (urlTarget !== "") {
      window.localStorage.setItem(storageKey, urlTarget);
      url.searchParams.delete("target");
      window.history.replaceState(
        window.history.state,
        "",
        `${url.pathname}${url.search}${url.hash}`,
      );
    }
    void loadPreviewDocumentState(
      documentFolder,
      pageFileName,
      target,
      false,
      storageKey,
    );
  }

  async function submitPreviewSelection(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    await loadPreviewDocumentState(
      data.document.folderName,
      data.page.fileName,
      selectedTarget,
      true,
      previewStorageKey,
    );
  }

  async function loadPreviewDocumentState(
    documentFolder: string,
    pageFileName: string,
    target: string,
    persistSelection: boolean,
    storageKey: string,
  ): Promise<void> {
    // preview target を API で読み込み、遅い古い response が新しい選択を上書きしないよう request id で捨てる。
    const requestId = previewRequestId + 1;
    previewRequestId = requestId;
    if (persistSelection) {
      if (target === "") window.localStorage.removeItem(storageKey);
      else window.localStorage.setItem(storageKey, target);
    }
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
    if (!response.ok || requestId !== previewRequestId) return;
    const body = (await response.json()) as PreviewResponse;
    if (requestId !== previewRequestId) return;
    selectedTarget = body.selectedTarget;
    loadedPreviewDocumentState = body.documentState;
    selectedTask = body.selectedTask;
    relations = body.relations;
    previewVersion += 1;
  }
</script>

<svelte:head>
  <title
    >{m.page} {data.page.pageOrder} - {data.document.title} - {m.appName}</title
  >
</svelte:head>

<main class="document-page-detail">
  {#snippet sidebarControls()}
    <AnnotationPageSidebarNavigation
      backTarget={{
        kind: "document",
        documentFolder: data.document.folderName,
      }}
      backLabel={data.document.title}
      pageNumber={data.page.pageOrder}
      fileName={data.page.fileName}
      hasPrevious={data.previousPage !== null}
      hasNext={data.nextPage !== null}
      messages={data.messages}
      onNavigate={navigatePreview}
    />
    <form
      class="preview-picker"
      onsubmit={(event) => void submitPreviewSelection(event)}
    >
      <label class="field">
        <span>{m.previewPayload}</span>
        <select name="target" bind:value={selectedTarget}>
          <option value="">{m.previewImageOnly}</option>
          {#each data.options as option (option.kind === "import_snapshot" ? option.importSnapshotId : option.taskPageId)}
            <option
              value={option.kind === "import_snapshot"
                ? `import-source:${option.importSourceId}`
                : `task-page:${option.taskPageId}`}>{option.label}</option
            >
          {/each}
        </select>
      </label>
      <button type="submit">{m.preview}</button>
    </form>
  {/snippet}

  {#key `${data.page.fileName}:${selectedTarget}:${previewVersion}`}
    <AnnotationCanvas
      taskId={selectedTask?.taskId}
      taskPageId={selectedTask?.taskPageId}
      document={previewDocumentState}
      categories={data.categories}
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
  .document-page-detail {
    display: grid;
    grid-template-rows: minmax(0, 1fr);
    min-height: 100dvh;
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
  .preview-picker select,
  .preview-picker button {
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    max-width: 100%;
  }
</style>
