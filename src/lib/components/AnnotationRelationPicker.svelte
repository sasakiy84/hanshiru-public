<script lang="ts">
  import { buildGroupBounds } from "$lib/annotation/graph-operations";
  import { parseAnnotationTargetPageResponse } from "$lib/annotation/save-response";
  import AnnotationCropPreview from "$lib/components/AnnotationCropPreview.svelte";
  import type { MessageBundle } from "$lib/i18n/messages";
  import type {
    AnnotationBox,
    AnnotationCategory,
    AnnotationNodeRef,
    AnnotationRelation,
    AnnotationRelationType,
    AnnotationRemoteNodeSummary,
    AnnotationTargetPageResponse,
    AnnotationTargetPageSummary,
  } from "$lib/types/domain";

  type PickerState =
    | { status: "idle" }
    | { status: "loading" }
    | { status: "success"; response: AnnotationTargetPageResponse }
    | { status: "error"; message: string };

  let {
    currentTaskPageId,
    source,
    stateVersion,
    targetPageSummaries,
    categories,
    relationTypes,
    targetNodesUrlTemplate,
    messages,
    editingRelation = null,
    onAdd,
  }: {
    currentTaskPageId: string;
    source: AnnotationNodeRef | null;
    stateVersion: number;
    targetPageSummaries: AnnotationTargetPageSummary[];
    categories: AnnotationCategory[];
    relationTypes: AnnotationRelationType[];
    targetNodesUrlTemplate: string;
    messages: MessageBundle;
    editingRelation?: AnnotationRelation | null;
    onAdd: (
      relation: AnnotationRelation,
      remoteNodeSummary: AnnotationRemoteNodeSummary,
    ) => void;
  } = $props();

  let dialog: HTMLDialogElement;
  let targetTaskPageId = $state("");
  let selectedNodeKey = $state("");
  let direction = $state<"current_to_target" | "target_to_current">(
    "current_to_target",
  );
  let selectedRelationTypeIds = $state.raw<string[]>([]);
  let pickerState = $state.raw<PickerState>({ status: "idle" });
  let abortController: AbortController | null = null;
  const availablePages = $derived(
    targetPageSummaries.filter(
      (summary) => summary.taskPage.id !== currentTaskPageId,
    ),
  );
  const targetNodes = $derived.by(
    (): Array<{ node: AnnotationNodeRef; label: string }> => {
      const current = pickerState;
      if (current.status !== "success") return [];
      return [
        ...current.response.document.boxes.map((box) => ({
          node: {
            taskPageId: current.response.taskPage.id,
            nodeType: "box" as const,
            nodeId: box.boxId,
          },
          label: box.text?.trim() || box.boxId,
        })),
        ...current.response.document.groups.map((group) => ({
          node: {
            taskPageId: current.response.taskPage.id,
            nodeType: "group" as const,
            nodeId: group.groupId,
          },
          label: group.groupId,
        })),
      ];
    },
  );
  const targetGroupBounds = $derived.by(() => {
    const current = pickerState;
    if (current.status !== "success") return new Map();
    return buildGroupBounds(
      current.response.document.boxes,
      current.response.document.groups,
      { width: 1, height: 1 },
      0,
    );
  });

  function openPicker(): void {
    if (source === null) return;
    const existingRemoteNode =
      editingRelation === null
        ? null
        : ([editingRelation.source, editingRelation.target].find(
            (node) => node.taskPageId !== currentTaskPageId,
          ) ?? null);
    targetTaskPageId = existingRemoteNode?.taskPageId ?? "";
    selectedNodeKey =
      existingRemoteNode === null
        ? ""
        : `${existingRemoteNode.nodeType}:${existingRemoteNode.nodeId}`;
    selectedRelationTypeIds = [
      ...(editingRelation?.relationTypeIds ?? []),
    ];
    direction =
      editingRelation?.source.taskPageId === currentTaskPageId
        ? "current_to_target"
        : editingRelation === null
          ? "current_to_target"
          : "target_to_current";
    pickerState = { status: "idle" };
    dialog.showModal();
    if (targetTaskPageId !== "") void loadTargetPage(targetTaskPageId);
  }

  function selectTargetPage(taskPageId: string): void {
    if (taskPageId === targetTaskPageId && pickerState.status === "success")
      return;
    targetTaskPageId = taskPageId;
    selectedNodeKey = "";
    void loadTargetPage(taskPageId);
  }

  async function loadTargetPage(taskPageId = targetTaskPageId): Promise<void> {
    abortController?.abort();
    if (taskPageId === "") {
      pickerState = { status: "idle" };
      return;
    }
    const controller = new AbortController();
    abortController = controller;
    pickerState = { status: "loading" };
    const existingRemoteNode =
      editingRelation === null
        ? null
        : ([editingRelation.source, editingRelation.target].find(
            (node) =>
              node.taskPageId === taskPageId &&
              node.taskPageId !== currentTaskPageId,
          ) ?? null);
    selectedNodeKey =
      existingRemoteNode === null
        ? ""
        : `${existingRemoteNode.nodeType}:${existingRemoteNode.nodeId}`;
    try {
      const targetNodesUrl = targetNodesUrlTemplate.replace(
        "{taskPageId}",
        encodeURIComponent(taskPageId),
      );
      const response = await fetch(targetNodesUrl, { signal: controller.signal });
      if (!response.ok) throw new Error(messages.relationTargetLoadFailed);
      const body = parseAnnotationTargetPageResponse(await response.json());
      if (body === null)
        throw new Error(messages.relationTargetLoadFailed);
      if (body.stateVersion !== stateVersion) {
        pickerState = {
          status: "error",
          message: messages.taskStateChanged,
        };
        return;
      }
      if (targetTaskPageId !== taskPageId) return;
      pickerState = { status: "success", response: body };
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === "AbortError")
        return;
      if (targetTaskPageId !== taskPageId) return;
      pickerState = {
        status: "error",
        message: messages.relationTargetLoadFailed,
      };
    } finally {
      if (abortController === controller) abortController = null;
    }
  }

  function groupPreviewCoordinates(groupId: string): [number, number, number, number] | null {
    const bounds = targetGroupBounds.get(groupId);
    return bounds === undefined
      ? null
      : [bounds.x, bounds.y, bounds.x + bounds.width, bounds.y + bounds.height];
  }

  function pageBoxCount(summary: AnnotationTargetPageSummary): string {
    return messages.relationTargetBoxCount.replace(
      "{count}",
      String(summary.boxCount),
    );
  }

  function boxCategoryNames(box: AnnotationBox): string {
    const names = box.categoryIds.map(
      (categoryId) =>
        categories.find((category) => category.id === categoryId)?.name ??
        categoryId,
    );
    return names.join(", ") || messages.uncategorized;
  }

  function toggleType(typeId: string): void {
    selectedRelationTypeIds = selectedRelationTypeIds.includes(typeId)
      ? selectedRelationTypeIds.filter((id) => id !== typeId)
      : [...selectedRelationTypeIds, typeId];
  }

  function addRelation(): void {
    if (source === null) return;
    const target = targetNodes.find(
      (candidate) =>
        `${candidate.node.nodeType}:${candidate.node.nodeId}` ===
        selectedNodeKey,
    )?.node;
    if (target === undefined) return;
    const relation = {
      relationId: editingRelation?.relationId ?? crypto.randomUUID(),
      relationTypeIds: [...selectedRelationTypeIds],
      source: direction === "current_to_target" ? source : target,
      target: direction === "current_to_target" ? target : source,
    };
    const remoteNodeSummary = buildRemoteNodeSummary(target);
    if (remoteNodeSummary === null) return;
    onAdd(relation, remoteNodeSummary);
    dialog.close();
  }

  function buildRemoteNodeSummary(node: AnnotationNodeRef): AnnotationRemoteNodeSummary | null {
    const current = pickerState;
    if (current.status !== "success") return null;
    const box = node.nodeType === "box"
      ? current.response.document.boxes.find((item) => item.boxId === node.nodeId)
      : undefined;
    const xyxyNormalized = box?.xyxyNormalized ?? (node.nodeType === "group"
      ? groupPreviewCoordinates(node.nodeId)
      : null);
    const text = box?.text ?? null;
    return {
      node,
      taskPageOrder: current.response.taskPage.taskPageOrder,
      pageFileName: current.response.taskPage.fileName,
      label: (text?.trim() || node.nodeId).slice(0, 80),
      text,
      preview: xyxyNormalized === null ? null : {
        imageUrl: current.response.document.imageUrl,
        imageWidth: current.response.document.imageWidth,
        imageHeight: current.response.document.imageHeight,
        xyxyNormalized,
      },
    };
  }

  function closePicker(): void {
    abortController?.abort();
    dialog.close();
  }
</script>

<button
  type="button"
  class:primary={editingRelation === null}
  disabled={source === null || availablePages.length === 0}
  onclick={openPicker}
  >{editingRelation === null
    ? messages.addCrossPageRelation
    : messages.editRelation}</button
>

<dialog
  class="relation-picker"
  bind:this={dialog}
  aria-label={editingRelation === null
    ? messages.addCrossPageRelation
    : messages.editRelation}
  onclose={() => abortController?.abort()}
>
  <header>
    <h2>{editingRelation === null
        ? messages.addCrossPageRelation
        : messages.editRelation}</h2>
    <button type="button" onclick={closePicker}>{messages.close}</button>
  </header>

  <div class="relation-picker-content">
    <section class="page-selection" aria-label={messages.relationTargetPage}>
      <div class="section-heading">
        <h3>{messages.relationTargetPage}</h3>
        <p>{messages.relationTargetPageHelp}</p>
      </div>
      <div class="page-grid" class:page-grid-expanded={targetTaskPageId === ""} role="list">
        {#each availablePages as summary (summary.taskPage.id)}
          <div role="listitem">
            <button
              type="button"
              class="page-card"
              class:selected={targetTaskPageId === summary.taskPage.id}
              aria-pressed={targetTaskPageId === summary.taskPage.id}
              aria-label={`P${summary.taskPage.taskPageOrder} — ${summary.taskPage.fileName}, ${pageBoxCount(summary)}`}
              disabled={summary.boxCount === 0}
              onclick={() => selectTargetPage(summary.taskPage.id)}
            >
              <span class="page-thumbnail">
                <img
                  src={summary.imageUrl}
                  alt={summary.taskPage.fileName}
                  loading="lazy"
                  width={summary.imageWidth ?? undefined}
                  height={summary.imageHeight ?? undefined}
                />
              </span>
              <strong
                >P{summary.taskPage.taskPageOrder} — {summary.taskPage
                  .fileName}</strong
              >
              <small>{pageBoxCount(summary)}</small>
            </button>
          </div>
        {/each}
      </div>
    </section>

    {#if pickerState.status === "loading"}
      <p role="status" aria-live="polite">
        {messages.loadingRelationTargets}
      </p>
    {:else if pickerState.status === "error"}
      <div class="load-error">
        <p class="error" role="status" aria-live="polite">
          {pickerState.message}
        </p>
        <button type="button" onclick={() => void loadTargetPage()}
          >{messages.retry}</button
        >
      </div>
    {:else if pickerState.status === "success"}
      <section
        class="selected-page"
        aria-label={messages.relationTargetPageOverview}
      >
        <div class="section-heading">
          <h3>{messages.relationTargetPageOverview}</h3>
          <p>
            P{pickerState.response.taskPage.taskPageOrder} — {pickerState
              .response.taskPage.fileName}
          </p>
        </div>
        <figure class="target-preview">
          <img
            src={pickerState.response.document.imageUrl}
            alt={pickerState.response.taskPage.fileName}
            width={pickerState.response.document.imageWidth ?? undefined}
            height={pickerState.response.document.imageHeight ?? undefined}
          />
          {#each pickerState.response.document.boxes as box (box.boxId)}
            <button
              type="button"
              class:selected={selectedNodeKey === `box:${box.boxId}`}
              aria-label={`${messages.relationTargetNode}: ${box.text?.trim() || box.boxId}. ${messages.category}: ${boxCategoryNames(box)}`}
              style:left={`${box.xyxyNormalized[0] * 100}%`}
              style:top={`${box.xyxyNormalized[1] * 100}%`}
              style:width={`${(box.xyxyNormalized[2] - box.xyxyNormalized[0]) * 100}%`}
              style:height={`${(box.xyxyNormalized[3] - box.xyxyNormalized[1]) * 100}%`}
              onclick={() => (selectedNodeKey = `box:${box.boxId}`)}
            >
              <span class="target-box-category" aria-hidden="true">
                {boxCategoryNames(box)}
              </span>
            </button>
          {/each}
        </figure>
      </section>

      {#if targetNodes.length === 0}
        <p>{messages.noSavedTargetNodes}</p>
      {:else}
        <fieldset>
          <legend>{messages.relationTargetNode}</legend>
          <h3 class="box-preview-heading">
            {messages.relationTargetBoxPreviews}
          </h3>
          <div class="target-list">
            {#each pickerState.response.document.boxes as box (box.boxId)}
              <label
                class="target-node-card"
                class:selected={selectedNodeKey === `box:${box.boxId}`}
              >
                <input
                  type="radio"
                  bind:group={selectedNodeKey}
                  value={`box:${box.boxId}`}
                />
                <AnnotationCropPreview
                  imageUrl={pickerState.response.document.imageUrl}
                  imageWidth={pickerState.response.document.imageWidth}
                  imageHeight={pickerState.response.document.imageHeight}
                  xyxyNormalized={box.xyxyNormalized}
                  label={`box: ${box.text?.trim() || box.boxId}`}
                  previewWidth={192}
                  previewHeight={144}
                />
                <span class="target-node-details">
                  <strong>box: {box.text?.trim() || box.boxId}</strong>
                  <small class="target-node-category"
                    >{messages.category}: {boxCategoryNames(box)}</small
                  >
                  <small>{box.boxId}</small>
                </span>
              </label>
            {/each}
            {#each pickerState.response.document.groups as group (group.groupId)}
              {@const previewCoordinates = groupPreviewCoordinates(group.groupId)}
              <label
                class="target-node-card"
                class:selected={selectedNodeKey === `group:${group.groupId}`}
              >
                <input
                  type="radio"
                  bind:group={selectedNodeKey}
                  value={`group:${group.groupId}`}
                />
                {#if previewCoordinates !== null}
                  <AnnotationCropPreview
                    imageUrl={pickerState.response.document.imageUrl}
                    imageWidth={pickerState.response.document.imageWidth}
                    imageHeight={pickerState.response.document.imageHeight}
                    xyxyNormalized={previewCoordinates}
                    label={`group: ${group.groupId}`}
                    previewWidth={192}
                    previewHeight={144}
                  />
                {:else}
                  <span class="missing-preview" aria-hidden="true">—</span>
                {/if}
                <span class="target-node-details">
                  <strong>group: {group.groupId}</strong>
                </span>
              </label>
            {/each}
          </div>
        </fieldset>
        <fieldset>
          <legend>{messages.relationDirection}</legend>
          <label
            ><input
              type="radio"
              bind:group={direction}
              value="current_to_target"
            /> {messages.currentToTarget}</label
          >
          <label
            ><input
              type="radio"
              bind:group={direction}
              value="target_to_current"
            /> {messages.targetToCurrent}</label
          >
        </fieldset>
        <fieldset>
          <legend>{messages.relationType}</legend>
          {#each relationTypes.filter((type) => type.isSelectable) as relationType (relationType.id)}
            <label
              ><input
                type="checkbox"
                checked={selectedRelationTypeIds.includes(relationType.id)}
                onchange={() => toggleType(relationType.id)}
              /> {relationType.name}</label
            >
          {/each}
        </fieldset>
        <button
          type="button"
          class="primary"
          disabled={selectedNodeKey === ""}
          onclick={addRelation}
          >{editingRelation === null
            ? messages.addRelation
            : messages.editRelation}</button
        >
      {/if}
    {/if}
  </div>
</dialog>

<style>
  .relation-picker {
    box-sizing: border-box;
    width: min(1600px, calc(100vw - 32px));
    max-width: none;
    max-height: calc(100dvh - 32px);
    overflow: hidden;
    border: 1px solid #94a3b8;
    border-radius: 10px;
    padding: 0;
  }
  .relation-picker[open] {
    display: flex;
    flex-direction: column;
  }
  .relation-picker::backdrop {
    background: rgb(15 23 42 / 45%);
  }
  .relation-picker-content {
    box-sizing: border-box;
    display: grid;
    min-height: 0;
    gap: 18px;
    overflow: auto;
    padding: 18px;
  }
  header {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 12px 18px;
    border-bottom: 1px solid #d8dee8;
    background: #fff;
  }
  header button {
    flex-shrink: 0;
  }
  h2,
  h3,
  p {
    margin: 0;
  }
  h3 {
    font-size: 0.95rem;
  }
  fieldset,
  .page-selection,
  .selected-page,
  .section-heading,
  .load-error {
    display: grid;
    min-width: 0;
    gap: 8px;
  }
  label {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .section-heading p {
    color: #475569;
    font-size: 0.85rem;
  }
  .page-grid {
    display: grid;
    max-height: min(440px, 48dvh);
    grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
    gap: 10px;
    overflow: auto;
    padding: 2px;
  }
  .page-grid-expanded {
    max-height: max(10rem, calc(100dvh - 11rem));
  }
  .page-card {
    box-sizing: border-box;
    display: grid;
    width: 100%;
    min-width: 0;
    gap: 6px;
    border: 1px solid #cbd5e1;
    border-radius: 8px;
    background: #fff;
    padding: 8px;
    color: #0f172a;
    text-align: left;
  }
  .page-card.selected {
    border-color: #0f766e;
    background: #ecfdf5;
    box-shadow: inset 0 0 0 1px #0f766e;
  }
  .page-card:disabled {
    border-color: #d8dee8;
    background: #e2e8f0;
    color: #64748b;
    cursor: not-allowed;
    opacity: 0.68;
  }
  .page-card strong,
  .page-card small {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .page-thumbnail {
    display: flex;
    height: 240px;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    border: 1px solid #e2e8f0;
    border-radius: 6px;
    background: #f8fafc;
  }
  .page-thumbnail img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  .selected-page {
    border-top: 1px solid #d8dee8;
    padding-top: 16px;
  }
  .target-list {
    display: grid;
    max-height: min(560px, 60dvh);
    overflow: auto;
    gap: 6px;
  }
  .target-preview {
    position: relative;
    width: min(100%, 1060px);
    margin: 0 auto;
  }
  .target-preview img {
    display: block;
    width: 100%;
    height: auto;
  }
  .target-preview button {
    position: absolute;
    min-width: 6px;
    min-height: 6px;
    border: 2px solid #0f766e;
    background: rgb(15 118 110 / 18%);
    padding: 0;
  }
  .target-box-category {
    position: absolute;
    z-index: 2;
    bottom: calc(100% + 5px);
    left: 50%;
    display: none;
    box-sizing: border-box;
    width: max-content;
    max-width: min(14rem, 70vw);
    transform: translateX(-50%);
    border: 1px solid #334155;
    border-radius: 5px;
    padding: 4px 6px;
    color: #fff;
    background: #1e293b;
    font-size: 0.75rem;
    line-height: 1.3;
    overflow-wrap: anywhere;
    text-align: left;
  }
  .target-preview button:is(:hover, :focus-visible) .target-box-category {
    display: block;
  }
  .target-preview button.selected {
    border-color: #dc2626;
    background: rgb(220 38 38 / 24%);
  }
  .box-preview-heading {
    margin-top: 2px;
    color: #334155;
  }
  .target-node-card {
    display: grid;
    grid-template-columns: auto 192px minmax(0, 1fr);
    gap: 8px;
    border: 1px solid #d8dee8;
    border-radius: 7px;
    background: #fff;
    padding: 7px;
  }
  .target-node-card.selected {
    border-color: #0f766e;
    background: #ecfdf5;
  }
  .missing-preview {
    display: flex;
    width: 192px;
    height: 144px;
    align-items: center;
    justify-content: center;
    border: 1px solid rgb(51 65 85 / 22%);
    border-radius: 6px;
    color: #94a3b8;
    background: #f8fafc;
  }
  .target-node-details {
    display: grid;
    min-width: 0;
    gap: 3px;
  }
  .target-node-details strong,
  .target-node-details small {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .target-node-details small {
    color: #64748b;
  }
  .target-node-details .target-node-category {
    color: #334155;
    font-weight: 600;
  }
  .error {
    color: #b91c1c;
  }
  @media (max-width: 620px) {
    .relation-picker {
      width: calc(100vw - 16px);
    }
    .relation-picker-content {
      padding: 12px;
    }
    header {
      padding-inline: 12px;
    }
    .page-grid {
      grid-template-columns: minmax(0, 1fr);
    }
    .page-thumbnail {
      height: 240px;
    }
    .target-node-card {
      grid-template-columns: auto minmax(0, 1fr);
    }
    .target-node-details {
      grid-column: 1 / -1;
    }
  }
</style>
