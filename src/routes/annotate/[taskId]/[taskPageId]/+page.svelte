<script lang="ts">
  import { goto, invalidateAll, replaceState } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import { onMount, tick } from "svelte";
  import AnnotationCanvas from "$lib/components/AnnotationCanvas.svelte";
  import AnnotationPageSidebarNavigation from "$lib/components/AnnotationPageSidebarNavigation.svelte";
  import type { PageData } from "./$types";

  type PendingNavigation =
    | { kind: "tasks"; taskId: string }
    | {
        kind: "annotation";
        taskId: string;
        taskPageId: string;
        search: "" | `?${string}`;
      };

  let { data }: { data: PageData } = $props();
  const m = $derived(data.messages);
  let canvasDirty = $state(false);
  let pendingNavigation = $state<PendingNavigation | null>(null);
  let saveCurrentCanvas: (() => Promise<boolean>) | null = null;
  let dirtyDialog: HTMLDialogElement;
  let importSaveDialog: HTMLDialogElement;
  let navigationMessage = $state<string | null>(null);
  let importSavePromptData: PageData | null = null;
  let previewImportOverride = $state<boolean | null>(null);
  const previewImport = $derived(previewImportOverride ?? data.previewImport);
  const workflowEditable = $derived(
    data.workflowStatus === "pending" || data.workflowStatus === "in_progress",
  );
  const previewStorageKey = "hanshiru.annotate.previewImport";

  onMount(() => {
    const storedPreview = window.localStorage.getItem(previewStorageKey);
    if (storedPreview === "1" || storedPreview === "0")
      previewImportOverride = storedPreview === "1";
  });

  function registerSaveHandle(saveCurrent: () => Promise<boolean>): void {
    // import を編集データとして読み込んだ直後だけ、誤って未保存のまま作業を進めないよう保存確認を出す。
    saveCurrentCanvas = saveCurrent;
    const importSaveKey = `${data.taskId}:${data.taskPage.id}:${data.selectedImportSourceId ?? ""}`;
    if (
      data.initiallyDirty &&
      page.state.completedImportSaveKey === importSaveKey
    ) {
      // shallow replace 前の page data が履歴復帰で再利用された場合は、現在の URL から
      // 保存済み state を再取得する。ページを離れているため editor history の破棄も許容される。
      importSavePromptData = data;
      const currentUrl = new URL(window.location.href);
      const searchAndHash = `${currentUrl.search}${currentUrl.hash}` as
        | ""
        | `?${string}`
        | `#${string}`;
      void goto(resolve(`/annotate/[taskId]/[taskPageId]${searchAndHash}`, {
        taskId: data.taskId,
        taskPageId: data.taskPage.id,
      }), {
        replaceState: true,
        invalidateAll: true,
        state: page.state,
      });
      return;
    }
    if (
      !workflowEditable ||
      previewImport ||
      !data.initiallyDirty ||
      importSavePromptData === data
    )
      return;
    importSavePromptData = data;
    void tick().then(() => importSaveDialog.showModal());
  }

  function updatePreviewImport(event: Event): void {
    // preview checkbox の状態を localStorage に保存し、次回の import 読み込みでも同じ選択を復元する。
    if (!(event.currentTarget instanceof HTMLInputElement)) return;
    previewImportOverride = event.currentTarget.checked;
    window.localStorage.setItem(
      previewStorageKey,
      previewImportOverride ? "1" : "0",
    );
  }

  function interceptNavigation(event: SubmitEvent): void {
    // 未保存変更がある場合だけform遷移を止め、submitterを含むGET URLとして保持する。
    if (!canvasDirty) return;
    event.preventDefault();
    navigationMessage = null;
    if (event.currentTarget instanceof HTMLFormElement) {
      queueNavigation({
        kind: "annotation",
        taskId: data.taskId,
        taskPageId: data.taskPage.id,
        search: getFormNavigationSearch(event.currentTarget, event.submitter),
      });
    }
  }

  function openTaskList(event: MouseEvent): void {
    // 通常クリックだけ未保存確認の対象にし、新規タブなどのブラウザ標準操作は href に任せる。
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    queueNavigation({
      kind: "tasks",
      taskId: data.taskId,
    });
  }

  function requestPageNavigation(direction: "previous" | "next"): void {
    // ページ移動時も import source と preview 状態を引き継ぎ、連続ページで同じ取り込み結果を確認できるようにする。
    const taskPage =
      direction === "previous" ? data.previousTaskPage : data.nextTaskPage;
    if (taskPage === null) return;
    const searchParams = new URLSearchParams();
    if (
      data.selectedImportSourceId !== null &&
      data.selectedImportSourceId !== ""
    )
      searchParams.set("importSourceId", data.selectedImportSourceId);
    if (previewImport) searchParams.set("previewImport", "1");
    const search: "" | `?${string}` =
      searchParams.size === 0 ? "" : `?${searchParams.toString()}`;
    queueNavigation({
      kind: "annotation",
      taskId: data.taskId,
      taskPageId: taskPage.id,
      search,
    });
  }

  function queueNavigation(navigation: PendingNavigation): void {
    // 内部遷移をURLに畳み、dirtyなら確認dialogを経てからSvelteKit navigationを実行する。
    navigationMessage = null;
    if (!canvasDirty) {
      void navigate(navigation);
      return;
    }
    pendingNavigation = navigation;
    dirtyDialog.showModal();
  }

  async function saveAndContinue(): Promise<void> {
    // 保存待ち中の追加編集も clean になるまで続けて保存し、成功時だけ保留した遷移を再開する。
    if (pendingNavigation === null || saveCurrentCanvas === null) return;
    while (canvasDirty) {
      const saved = await saveCurrentCanvas();
      await tick();
      if (!saved) {
        pendingNavigation = null;
        dirtyDialog.close();
        navigationMessage = m.navigationStoppedAfterSaveFailure;
        return;
      }
    }
    await continuePendingNavigation();
  }

  function discardAndContinue(): void {
    // SPA内の遷移として実行し、実dirtyを偽装せずにbrowserのbeforeunload確認だけを重ねない。
    void continuePendingNavigation();
  }

  function handleBeforeUnload(event: BeforeUnloadEvent): void {
    // 未保存遷移を管理するrouteで、dirtyな編集がある場合だけ標準確認を出させる。
    if (!canvasDirty) return;
    event.preventDefault();
    event.returnValue = "";
  }

  async function saveLoadedImportNow(): Promise<void> {
    // import snapshot を編集データとして読み込んだ直後に、現在の canvas 状態を即時保存する。
    if (saveCurrentCanvas === null) return;
    const saved = await saveCurrentCanvas();
    importSaveDialog.close();
    if (!saved) {
      navigationMessage = m.importSnapshotSaveFailed;
    }
  }

  async function finishSuccessfulSave(): Promise<void> {
    // 保存時にcomponentを再生成せず、importの一度きりqueryだけをbrowser履歴から除く。
    if (!page.url.searchParams.has("loadImport")) return;
    const completedImportSaveKey = `${data.taskId}:${data.taskPage.id}:${data.selectedImportSourceId ?? ""}`;
    const nextUrl = new URL(page.url);
    nextUrl.searchParams.delete("loadImport");
    const searchAndHash = `${nextUrl.search}${nextUrl.hash}` as
      | ""
      | `?${string}`
      | `#${string}`;
    replaceState(
      resolve(`/annotate/[taskId]/[taskPageId]${searchAndHash}`, {
        taskId: data.taskId,
        taskPageId: data.taskPage.id,
      }),
      { ...page.state, completedImportSaveKey },
    );
  }

  function requestTaskPageNavigation(taskPageId: string): void {
    queueNavigation({ kind: "annotation", taskId: data.taskId, taskPageId, search: "" });
  }

  async function reloadAfterConflict(): Promise<void> {
    await invalidateAll();
  }

  function continueEditingLoadedImport(): void {
    importSaveDialog.close();
  }

  function cancelPendingNavigation(): void {
    pendingNavigation = null;
    dirtyDialog.close();
  }

  async function continuePendingNavigation(): Promise<void> {
    // 保留URLを取り出し、dialogを閉じてからSPA内で遷移する。失敗時は実dirtyがそのまま残る。
    const navigation = pendingNavigation;
    pendingNavigation = null;
    dirtyDialog.close();
    if (navigation === null) return;
    await navigate(navigation);
  }

  function navigate(navigation: PendingNavigation): Promise<void> {
    const request =
      navigation.kind === "tasks"
        ? goto(
            resolve(`/tasks?taskId=${encodeURIComponent(navigation.taskId)}`),
          )
        : goto(
            resolve(`/annotate/[taskId]/[taskPageId]${navigation.search}`, {
              taskId: navigation.taskId,
              taskPageId: navigation.taskPageId,
            }),
          );
    return request.catch(() => {
      navigationMessage = m.navigationFailed;
    });
  }

  function getFormNavigationSearch(
    form: HTMLFormElement,
    submitter: HTMLElement | null,
  ): "" | `?${string}` {
    // GET formのsuccessful controlsと押されたsubmit buttonをqueryへ変換する。
    const searchParams = new URLSearchParams();
    for (const [name, value] of new FormData(form)) {
      if (typeof value === "string") searchParams.append(name, value);
    }
    if (
      (submitter instanceof HTMLButtonElement ||
        submitter instanceof HTMLInputElement) &&
      submitter.name !== ""
    ) {
      searchParams.append(submitter.name, submitter.value);
    }
    const search = searchParams.toString();
    return search === "" ? "" : `?${search}`;
  }
</script>

<svelte:window onbeforeunload={handleBeforeUnload} />

<svelte:head>
  <title>{m.annotationEditor} - {m.appName}</title>
</svelte:head>

<main class="annotation-page">
  {#snippet sidebarControls()}
    <AnnotationPageSidebarNavigation
      backTarget={{ kind: "tasks" }}
      backLabel={m.tasks}
      pageNumber={data.taskPage.taskPageOrder}
      fileName={data.taskPage.fileName}
      hasPrevious={data.previousTaskPage !== null}
      hasNext={data.nextTaskPage !== null}
      messages={data.messages}
      onNavigate={requestPageNavigation}
      onBack={openTaskList}
    />
    <form method="get" class="load-form" onsubmit={interceptNavigation}>
      <label class="field">
        <span>{m.importSource}</span>
        <select name="importSourceId">
          <option value="">{m.noImportSource}</option>
          {#each data.importSources as source (source.id)}
            <option
              value={source.id}
              selected={data.selectedImportSourceId === source.id}
              >{source.name}</option
            >
          {/each}
        </select>
      </label>
      <label class="preview-toggle"
        ><input
          type="checkbox"
          name="previewImport"
          value="1"
          checked={previewImport}
          onchange={updatePreviewImport}
        /> <span>{m.preview}</span></label
      >
      <button type="submit" name="loadImport" value="1">{m.loadImport}</button>
    </form>
    {#if data.importLoadMessage}<p class="load-message">
        {data.importLoadMessage}
      </p>{/if}
    {#if navigationMessage}<p class="load-message" role="status">
        {navigationMessage}
      </p>{/if}
  {/snippet}

  {#key `${data.taskPage.id}:${data.stateVersion}:${data.selectedImportSourceId ?? ""}:${data.initiallyDirty}:${previewImport}`}
    <AnnotationCanvas
      taskId={data.taskId}
      taskPageId={data.taskPage.id}
      document={data.documentState}
      categories={data.categories}
      aliases={data.aliases}
      relationTypes={data.relationTypes}
      groupTypes={data.groupTypes}
      relationTypeCompositeColors={data.relationTypeCompositeColors}
      groupTypeCompositeColors={data.groupTypeCompositeColors}
      relationTypeColorDefaults={data.relationTypeColorDefaults}
      groupTypeColorDefaults={data.groupTypeColorDefaults}
      workflowStatus={data.workflowStatus}
      readonly={previewImport}
      allowPreviewGeometryEdit={previewImport}
      stateVersion={data.stateVersion}
      scopeFingerprint={data.scopeFingerprint}
      relations={data.relations}
      savedPageState={data.savedPageState}
      savedRelations={data.savedRelations}
      taskPages={data.taskPages}
      targetPageSummaries={data.targetPageSummaries}
      remoteNodeSummaries={data.remoteNodeSummaries}
      targetNodesUrlTemplate={data.targetNodesUrlTemplate}
      initiallyDirty={workflowEditable && data.initiallyDirty && !previewImport}
      saveUrl={previewImport ? null : data.saveUrl}
      vlmGraphTypeCandidateUrl={data.vlmGraphTypeCandidateUrl}
      messages={data.messages}
      onDirtyChange={(value) => (canvasDirty = value)}
      onSaveHandle={registerSaveHandle}
      onSaveSuccess={finishSuccessfulSave}
      onPageNavigate={requestPageNavigation}
      onTaskPageNavigate={requestTaskPageNavigation}
      onConflictReload={reloadAfterConflict}
      {sidebarControls}
    />
  {/key}

  <dialog class="dirty-dialog" bind:this={importSaveDialog}>
    <form method="dialog" class="dirty-dialog-content">
      <h2>{m.importSnapshotSaveTitle}</h2>
      <p>{m.importSnapshotSaveBody}</p>
      {#if data.importRelationImpact.count > 0}
        <p class="relation-impact" role="alert">
          {m.importCrossPageRelationImpact
            .replace("{count}", String(data.importRelationImpact.count))
            .replace("{pages}", data.importRelationImpact.pageFileNames.join(", "))}
        </p>
      {/if}
      <div class="dirty-dialog-actions">
        <button
          type="button"
          class="primary"
          onclick={() => void saveLoadedImportNow()}>{m.save}</button
        >
        <button type="button" onclick={continueEditingLoadedImport}
          >{m.continueEditing}</button
        >
      </div>
    </form>
  </dialog>

  <dialog
    class="dirty-dialog"
    bind:this={dirtyDialog}
    oncancel={cancelPendingNavigation}
  >
    <form method="dialog" class="dirty-dialog-content">
      <h2>{m.unsavedChangesTitle}</h2>
      <p>{m.unsavedChangesBody}</p>
      <div class="dirty-dialog-actions">
        <button
          type="button"
          class="primary"
          onclick={() => void saveAndContinue()}>{m.saveAndContinue}</button
        >
        <button type="button" onclick={discardAndContinue}
          >{m.discardAndContinue}</button
        >
        <button type="button" onclick={cancelPendingNavigation}
          >{m.cancel}</button
        >
      </div>
    </form>
  </dialog>
</main>

<style>
  .annotation-page {
    display: grid;
    min-height: calc(100vh - 55px);
  }
  .dirty-dialog {
    max-width: 420px;
    border: 1px solid #aab4c2;
    border-radius: 8px;
    padding: 0;
    background: #ffffff;
    color: #111827;
  }
  .dirty-dialog::backdrop {
    background: rgba(15, 23, 42, 0.36);
  }
  .dirty-dialog-content {
    display: grid;
    gap: 14px;
    padding: 18px;
  }
  .dirty-dialog-content h2,
  .dirty-dialog-content p {
    margin: 0;
  }
  .relation-impact {
    border-left: 4px solid #b45309;
    padding-left: 10px;
    color: #78350f;
  }
  .preview-toggle {
    display: flex;
    align-items: center;
    gap: 8px;
    color: #334155;
    line-height: 1.3;
  }
  .preview-toggle input[type="checkbox"] {
    box-sizing: border-box;
    width: 16px;
    height: 16px;
    min-width: 16px;
    min-height: 16px;
    margin: 0;
    padding: 0;
    accent-color: #0f766e;
  }
  .dirty-dialog-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
  }
  p {
    margin: 0;
  }
</style>
