<script lang="ts">
  import { createAnnotationSaveController } from "$lib/annotation/save-controller";
  import { emptyConsiderationFingerprint, parseConsiderationResponse } from "$lib/annotation/considerations";
  import { parseAnnotationSaveError } from "$lib/annotation/save-response";
  import BoxConsiderationEditor from "$lib/components/BoxConsiderationEditor.svelte";
  import { rememberRecentDocument } from "$lib/recent-documents";
  import { imageScaleToFit } from "$lib/annotation/viewport";
  import {
    annotationDisplaySettingsKey,
    parseAnnotationDisplaySettings,
  } from "$lib/annotation/display-settings";
  import { resolve } from "$app/paths";
  import { onMount, tick } from "svelte";
  import type { Snippet } from "svelte";
  import type Konva from "konva";
  import {
    buildAnnotationBoxTemplateFromSelection,
    buildAnnotationCommandFromKeyboard,
    canEdit,
  } from "$lib/annotation/commands";
  import {
    commitEditorSnapshot,
    createEditorHistory,
    isEditorHistoryDirty,
    markEditorHistorySaved,
    redoEditorHistory,
    undoEditorHistory,
    type AnnotationEditorHistory,
  } from "$lib/annotation/editor-history";
  import { countLocalCrossPageRelations } from "$lib/annotation/cross-page-relations";
  import {
    addEditorBox,
    addEditorRelation,
    removeEditorBoxes,
    removeEditorGroups,
    removeEditorRelation,
    transformEditorBox,
  } from "$lib/annotation/editor-transitions";
  import {
    moveSelectedBoxesWithinImage,
    pointToNormalizedBox,
    retrieveBoxesIntersectingRange,
    scaledImageRectToNormalizedBox,
  } from "$lib/annotation/geometry";
  import {
    annotationBoxPixelRect,
    boxArea,
    buildAnnotationEdgeRenderAttrs,
    buildAnnotationRenderBoxes,
    colorWithAlpha,
  } from "$lib/annotation/rendering";
  import {
    buildGroupBounds,
    canAddGroupMember as canAddGroupMemberToGroups,
    canCreateGroupWithMembers,
    nodeCenter,
    nodeKey,
    nodeReferencesBox,
    nodeReferencesGroup,
    retrieveGroupMemberBoxIds,
  } from "$lib/annotation/graph-operations";
  import {
    buildCategoryCountSummary,
    buildGraphTypeCountSummary,
    filterAndSortAnnotationBoxes,
    type BoxSortOrder,
  } from "$lib/annotation/sidebar-summary";
  import AnnotationToolbar from "$lib/components/AnnotationToolbar.svelte";
  import { boxCategorySelectionState, toggleBoxCategory } from "$lib/annotation/box-categories";
  import AnnotationCropPreview from "$lib/components/AnnotationCropPreview.svelte";
  import AnnotationRelationPicker from "$lib/components/AnnotationRelationPicker.svelte";
  import MarkdownDescriptionList from "$lib/components/MarkdownDescriptionList.svelte";
  import { KonvaNodeRegistry } from "$lib/annotation/konva-node-registry";
  import {
    parseSafeMarkdown,
    type SafeMarkdownBlock,
  } from "$lib/markdown/safe-markdown";
  import {
    parseVlmGraphTypeCandidateResponse,
    readErrorReason,
  } from "$lib/annotation/vlm-candidate-response";
  import type {
    AnnotationBox,
    AnnotationCategory,
    AnnotationCategoryAlias,
    AnnotationDocument,
    AnnotationGraphEdge,
    AnnotationGraphGroup,
    AnnotationGraphNode,
    AnnotationNodeRef,
    AnnotationNodePreview,
    AnnotationGroupType,
    AnnotationEditorSnapshot,
    AnnotationPageState,
    AnnotationRelation,
    AnnotationRemoteNodeSummary,
    AnnotationRelationType,
    AnnotationSaveResponse,
    BoxConsideration,
    AnnotationTargetPageSummary,
    AnnotationTaskPage,
    GraphTypeColorDefaults,
    GraphTypeCompositeColor,
    VlmGraphTypeCandidateRequest,
    VlmGraphTypeJudgeResult,
    VlmGraphTypePromptPreview,
    WorkflowStatus,
  } from "$lib/types/domain";
  import type { AnnotationBoxTemplate } from "$lib/annotation/commands";
  import type { MessageBundle } from "$lib/i18n/messages";

  type Props = {
    taskId?: string;
    taskPageId?: string;
    document: AnnotationDocument;
    categories: AnnotationCategory[];
    aliases?: AnnotationCategoryAlias[];
    relationTypes?: AnnotationRelationType[];
    groupTypes?: AnnotationGroupType[];
    relationTypeCompositeColors?: GraphTypeCompositeColor[];
    groupTypeCompositeColors?: GraphTypeCompositeColor[];
    relationTypeColorDefaults?: GraphTypeColorDefaults;
    groupTypeColorDefaults?: GraphTypeColorDefaults;
    workflowStatus: WorkflowStatus;
    readonly: boolean;
    stateVersion?: number;
    scopeFingerprint?: string;
    relations?: AnnotationRelation[];
    savedPageState?: AnnotationPageState;
    savedRelations?: AnnotationRelation[];
    taskPages?: AnnotationTaskPage[];
    targetPageSummaries?: AnnotationTargetPageSummary[];
    remoteNodeSummaries?: AnnotationRemoteNodeSummary[];
    targetNodesUrlTemplate?: string | null;
    saveUrl: string | null;
    vlmGraphTypeCandidateUrl?: string | null;
    messages: MessageBundle;
    onDirtyChange?: (dirty: boolean) => void;
    onSaveHandle?: (saveCurrent: () => Promise<boolean>) => void;
    onSaveSuccess?: (result: AnnotationSaveResponse, hasUnsavedChanges: boolean) => void | Promise<void>;
    initialConsiderations?: BoxConsideration[];
    initialSelectedBoxId?: string | null;
    onPageNavigate?: (direction: "previous" | "next") => void;
    onTaskPageNavigate?: (taskPageId: string) => void;
    onConflictReload?: () => void | Promise<void>;
    initiallyDirty?: boolean;
    sidebarControls?: Snippet<[textEditor: Snippet]>;
    allowPreviewGeometryEdit?: boolean;
  };

  let {
    taskId = undefined,
    taskPageId = undefined,
    document,
    categories,
    aliases = [],
    relationTypes = [],
    groupTypes = [],
    relationTypeCompositeColors = [],
    groupTypeCompositeColors = [],
    relationTypeColorDefaults = {
      untypedColorMain: "#64748b",
      unmatchedCompositeColorMain: "#475569",
    },
    groupTypeColorDefaults = {
      untypedColorMain: "#64748b",
      unmatchedCompositeColorMain: "#475569",
    },
    workflowStatus,
    readonly,
    stateVersion = 0,
    scopeFingerprint = "0".repeat(64),
    relations: initialRelations = [],
    savedPageState = undefined,
    savedRelations = [],
    taskPages = [],
    targetPageSummaries = [],
    remoteNodeSummaries = [],
    targetNodesUrlTemplate = null,
    saveUrl,
    vlmGraphTypeCandidateUrl = null,
    messages,
    onDirtyChange,
    onSaveHandle,
    onSaveSuccess,
    initialConsiderations = [],
    initialSelectedBoxId = null,
    onPageNavigate,
    onTaskPageNavigate,
    onConflictReload,
    initiallyDirty = false,
    sidebarControls,
    allowPreviewGeometryEdit = false,
  }: Props = $props();

  let scrollHost: HTMLDivElement;
  let host: HTMLDivElement;
  let boxes = $state.raw<AnnotationBox[]>([]);
  let groups = $state.raw<AnnotationGraphGroup[]>([]);
  let edges = $state.raw<AnnotationGraphEdge[]>([]);
  let crossPageRelations = $state.raw<AnnotationRelation[]>([]);
  let draftRemoteNodeSummaries = $state.raw<AnnotationRemoteNodeSummary[]>([]);
  let history = $state.raw<AnnotationEditorHistory | null>(null);
  let editorMode = $state<"region" | "graph">("region");
  let graphPanelTab = $state<"relations" | "groups">("relations");
  let selectedBoxCandidates = $state<string[]>([]);
  let considerations = $state.raw<BoxConsideration[]>([]);
  let considerationDrafts = $state.raw<Record<string, string | null>>({});
  let savedBoxIds = $state.raw<Set<string>>(new Set());
  let considerationSaveStatus = $state<"idle" | "loading" | "success" | "error">("idle");
  let considerationError = $state<string | null>(null);
  let pendingSaveAll: Promise<boolean> | null = null;
  const considerationEditable = $derived(!readonly && taskId !== undefined && taskPageId !== undefined);
  const considerationDirty = $derived(Object.keys(considerationDrafts).some((id) => boxes.some((box) => box.boxId === id)));
  let selectedGroupId = $state<string | null>(null);
  let selectedMemberGroupIds = $state<string[]>([]);
  let selectedEdgeId = $state<string | null>(null);
  let sourceNode = $state<AnnotationGraphNode | null>(null);
  let vlmPromptDialog: HTMLDialogElement;
  let saveToast: HTMLDivElement;
  let edgeEndpointEditMode = $state<"source" | "target" | null>(null);
  let selectedRelationTypeIds = $state<string[]>([]);
  let selectedGroupTypeIds = $state<string[]>([]);
  let dirty = $state(false);
  let finalizingSave = $state(false);
  let notice = $state<string | null>(null);
  let scale = $state(1);
  const sidebarId = $props.id();
  let displaySettings = $state(parseAnnotationDisplaySettings(null));
  const boxDisplayStyle = $derived(
    editorMode === "graph" ? displaySettings.graphBoxStyle : displaySettings,
  );
  let displaySettingsLoaded = $state(false);
  $effect(() => rememberRecentDocument(document.documentFolder));
  let currentStateVersion = $state(0);
  let currentScopeFingerprint = $state("0".repeat(64));
  let conflictBlocked = $state(false);
  let conflictDialog: HTMLDialogElement;
  let imageSize = $state({ width: 1200, height: 1600 });
  type CategoryMenuMode = "category" | "categories" | "alias";
  let contextMenuElement = $state<HTMLDivElement>();
  let contextMenu = $state<{
    x: number;
    y: number;
    mode: CategoryMenuMode;
    boxIds: string[];
  } | null>(null);
  const contextMenuViewportMargin = 8;
  const contextMenuWidth = 240;
  const contextMenuMaxHeight = 420;
  let hoveredBox = $state<{ boxId: string; x: number; y: number } | null>(null);
  let hoveredGraphElement = $state<{
    kind: "edge" | "group";
    id: string;
    x: number;
    y: number;
  } | null>(null);
  let copiedTemplate = $state<AnnotationBoxTemplate | null>(null);
  const selectedCategoryKeys = $derived(displaySettings.selectedCategoryKeys);
  let boxSortOrder = $state<BoxSortOrder>("document");
  let showBoxPreviews = $state(true);

  type VlmGraphTypeCandidateState =
    | { status: "idle" }
    | {
        status: "loading";
        target: VlmGraphTypeCandidateRequest["target"];
      }
    | {
        status: "succeeded";
        target: VlmGraphTypeCandidateRequest["target"];
        candidate: VlmGraphTypeJudgeResult;
        promptPreview: VlmGraphTypePromptPreview;
      }
    | {
        status: "failed";
        target: VlmGraphTypeCandidateRequest["target"];
        message: string;
      };

  const boxPreviewWidth = 76;
  const boxPreviewHeight = 57;

  const editable = $derived(
    canEdit(workflowStatus, readonly) && !finalizingSave,
  );
  const geometryEditable = $derived(
    (editable || allowPreviewGeometryEdit) && editorMode === "region",
  );
  const graphEditable = $derived(editable);
  const visibleBoxes = $derived(
    filterAndSortAnnotationBoxes(boxes, selectedCategoryKeys, boxSortOrder),
  );
  const visibleBoxIds = $derived(new Set(visibleBoxes.map((box) => box.boxId)));
  const selectedBoxIds = $derived(
    selectedBoxCandidates.filter((boxId) => visibleBoxIds.has(boxId)),
  );
  const selectedBoxes = $derived(
    boxes.filter((box: AnnotationBox) => selectedBoxIds.includes(box.boxId)),
  );
  const contextMenuBoxes = $derived.by((): AnnotationBox[] => {
    const targets = new Set(contextMenu?.boxIds ?? selectedBoxIds);
    return boxes.filter((box) => targets.has(box.boxId));
  });
  const selectedExistingMemberGroupIds = $derived(
    selectedMemberGroupIds.filter((groupId: string) =>
      groups.some((group: AnnotationGraphGroup) => group.groupId === groupId),
    ),
  );
  const canCreateSelectedGroup = $derived(
    (selectedBoxIds.length > 0 || selectedExistingMemberGroupIds.length > 0) &&
      canCreateGroupWithMembers(groups, selectedExistingMemberGroupIds),
  );
  const hoveredBoxRecord = $derived.by((): AnnotationBox | null => {
    const hover = hoveredBox;
    return hover === null
      ? null
      : (visibleBoxes.find((box: AnnotationBox) => box.boxId === hover.boxId) ??
          null);
  });
  const categoryCountSummary = $derived(
    buildCategoryCountSummary(boxes, categories, messages),
  );
  const allCategoriesSelected = $derived(
    selectedCategoryKeys === null ||
      categoryCountSummary.every((item) =>
        selectedCategoryKeys?.includes(item.key),
      ),
  );
  const noCategoriesSelected = $derived(
    categoryCountSummary.every(
      (item) =>
        selectedCategoryKeys !== null && !selectedCategoryKeys.includes(item.key),
    ),
  );
  const relationTypeCountSummary = $derived(
    buildGraphTypeCountSummary(
      edges.map((edge) => edge.relationTypeIds),
      relationTypes,
    ),
  );
  const groupTypeCountSummary = $derived(
    buildGraphTypeCountSummary(
      groups.map((group) => group.groupTypeIds),
      groupTypes,
    ),
  );
  const currentRemoteNodeSummaries = $derived([
    ...remoteNodeSummaries.filter(
      (summary) => !draftRemoteNodeSummaries.some(
        (draft) => nodeRefKey(draft.node) === nodeRefKey(summary.node),
      ),
    ),
    ...draftRemoteNodeSummaries,
  ]);
  const localCrossPageRelationCounts = $derived(
    countLocalCrossPageRelations(crossPageRelations, taskPageId),
  );
  const visibleCrossPageRelationBadgeCount = $derived(
    localCrossPageRelationCounts.box.size +
      (editorMode === "graph" ? localCrossPageRelationCounts.group.size : 0),
  );
  const hoveredBoxCrossPageRelationCount = $derived(
    hoveredBoxRecord === null
      ? 0
      : (localCrossPageRelationCounts.box.get(hoveredBoxRecord.boxId) ?? 0),
  );
  const localGroupPreviewBounds = $derived(
    buildGroupBounds(boxes, groups, { width: 1, height: 1 }, 0),
  );
  const selectableRelationTypes = $derived(
    relationTypes.filter((type: AnnotationRelationType) => type.isSelectable),
  );
  const selectedCategoryDescriptions = $derived.by(
    (): Array<{ id: string; name: string; blocks: SafeMarkdownBlock[] }> => {
      const selectedCategoryIds = new Set(
        selectedBoxes.flatMap((box: AnnotationBox) => box.categoryIds),
      );
      return categories
        .filter(
          (category: AnnotationCategory) =>
            selectedCategoryIds.has(category.id) &&
            category.descriptionMarkdown.trim() !== "",
        )
        .map((category: AnnotationCategory) => ({
          id: category.id,
          name: category.name,
          blocks: parseSafeMarkdown(category.descriptionMarkdown),
        }));
    },
  );

  const graphTypeDescriptions = $derived.by(
    (): Array<{ id: string; name: string; blocks: SafeMarkdownBlock[] }> => {
      if (editorMode !== "graph") return [];
      const selectedTypeIds =
        graphPanelTab === "relations"
          ? (edges.find(
              (edge: AnnotationGraphEdge) => edge.edgeId === selectedEdgeId,
            )?.relationTypeIds ?? [])
          : (groups.find(
              (group: AnnotationGraphGroup) =>
                group.groupId === selectedGroupId,
            )?.groupTypeIds ?? []);
      const typeOptions =
        graphPanelTab === "relations" ? relationTypes : groupTypes;
      const descriptions: Array<{
        id: string;
        name: string;
        blocks: SafeMarkdownBlock[];
      }> = [];
      for (const typeId of selectedTypeIds) {
        const graphType = typeOptions.find((type) => type.id === typeId);
        if (
          graphType === undefined ||
          graphType.descriptionMarkdown.trim() === ""
        )
          continue;
        descriptions.push({
          id: graphType.id,
          name: graphType.name,
          blocks: parseSafeMarkdown(graphType.descriptionMarkdown),
        });
      }
      return descriptions;
    },
  );
  const selectedGroupRecord = $derived(
    selectedGroupId === null
      ? null
      : (groups.find(
          (group: AnnotationGraphGroup) => group.groupId === selectedGroupId,
        ) ?? null),
  );
  const selectedGroupMemberBoxIds = $derived.by((): string[] =>
    selectedGroupRecord === null
      ? []
      : retrieveGroupMemberBoxIds(groups, selectedGroupRecord),
  );
  const selectedSourceCandidate = $derived.by(
    (): AnnotationGraphNode | null => {
      if (selectedEdgeId !== null) return null;
      if (selectedGroupId !== null)
        return { nodeType: "group", groupId: selectedGroupId };
      return selectedBoxIds.length === 1
        ? { nodeType: "box", boxId: selectedBoxIds[0] }
        : null;
    },
  );
  const qualifiedSourceNode = $derived.by((): AnnotationNodeRef | null => {
    if (sourceNode === null || taskPageId === undefined) return null;
    return sourceNode.nodeType === "box"
      ? { taskPageId, nodeType: "box", nodeId: sourceNode.boxId }
      : { taskPageId, nodeType: "group", nodeId: sourceNode.groupId };
  });
  const selectedEdgeRecord = $derived(
    selectedEdgeId === null
      ? null
      : (edges.find(
          (edge: AnnotationGraphEdge) => edge.edgeId === selectedEdgeId,
        ) ?? null),
  );
  let vlmCandidateState = $state.raw<VlmGraphTypeCandidateState>({
    status: "idle",
  });
  let vlmRequestSequence = 0;
  const selectedVlmTarget = $derived.by(
    ():
      | { kind: "edge"; edgeId: string }
      | { kind: "group"; groupId: string }
      | null => {
      if (graphPanelTab === "relations" && selectedEdgeRecord !== null)
        return { kind: "edge", edgeId: selectedEdgeRecord.edgeId };
      if (graphPanelTab === "groups" && selectedGroupRecord !== null)
        return { kind: "group", groupId: selectedGroupRecord.groupId };
      return null;
    },
  );
  const canRequestVlmGraphTypeCandidate = $derived(
    selectedVlmTarget !== null && canRequestVlmTarget(selectedVlmTarget),
  );
  const graphHoverLabel = $derived.by(
    (): {
      text: string;
      x: number;
      y: number;
      crossPageRelationCount: number;
    } | null => {
      const hovered = hoveredGraphElement;
      if (hovered === null) return null;
      if (hovered.kind === "edge") {
        const edge = edges.find(
          (item: AnnotationGraphEdge) => item.edgeId === hovered.id,
        );
        if (edge === undefined) return null;
        return {
          text: graphTypeDisplayName(edge.relationTypeIds, relationTypes),
          x: hovered.x,
          y: hovered.y,
          crossPageRelationCount: 0,
        };
      }
      const group = groups.find(
        (item: AnnotationGraphGroup) => item.groupId === hovered.id,
      );
      if (group === undefined) return null;
      return {
        text: groupDisplayName(group),
        x: hovered.x,
        y: hovered.y,
        crossPageRelationCount:
          localCrossPageRelationCounts.group.get(group.groupId) ?? 0,
      };
    },
  );

  let konva: typeof Konva | null = null;
  let stage: Konva.Stage | null = null;
  let imageLayer: Konva.Layer | null = null;
  let annotationLayer: Konva.Layer | null = null;
  let relationBadgeLayer: Konva.Layer | null = null;
  let selectionLayer: Konva.Layer | null = null;
  let transformer: Konva.Transformer | null = null;
  let imageNode: Konva.Image | null = null;
  let selectionRect: Konva.Rect | null = null;
  const boxNodes = new KonvaNodeRegistry<string, Konva.Rect>();
  const groupNodes = new KonvaNodeRegistry<string, Konva.Rect>();
  const edgeNodes = new KonvaNodeRegistry<string, Konva.Arrow>();
  const relationBadgeNodes = new KonvaNodeRegistry<string, Konva.Label>();
  let rangeStart: { x: number; y: number } | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let saveToastTimeout: ReturnType<typeof setTimeout> | null = null;
  const { save } = createAnnotationSaveController({
    readState: () => ({
      canSave: canEdit(workflowStatus, readonly) && !conflictBlocked,
      dirty,
      url: saveUrl,
      stateVersion: currentStateVersion,
      scopeFingerprint: currentScopeFingerprint,
    }),
    readSnapshot: currentEditorSnapshot,
    onSaved: applySavedState,
    onFailure: (failure) => {
      if (failure.kind === "conflict") {
        conflictBlocked = true;
        notice = messages.conflict;
        if (!conflictDialog.open) conflictDialog.showModal();
      } else {
        notice = failure.reason ?? messages.saveFailed;
      }
    },
  });
  let fitToViewport = true;
  let canvasReady = $state(false);

  const panMarginRatio = 0.15;
  const fitViewportMargin = 8;
  let minimumScale = 0.4;
  const maximumScale = 2;

  function attachScrollHost(element: HTMLDivElement): void {
    scrollHost = element;
  }

  function attachStageHost(element: HTMLDivElement): void {
    host = element;
  }

  onMount(() => {
    try {
      const stored = localStorage.getItem(annotationDisplaySettingsKey);
      if (stored !== null) displaySettings = parseAnnotationDisplaySettings(JSON.parse(stored));
    } catch {
      // ストレージが無効な環境や壊れた保存値では、既定の表示設定で編集を続ける。
    }
    displaySettingsLoaded = true;
    let disposed = false;
    void mountCanvas(() => disposed);

    return () => {
      disposed = true;
      window.removeEventListener("keydown", handleKeydown, true);
      window.removeEventListener("pointerup", finishRangeSelection);
      window.removeEventListener("pointercancel", finishRangeSelection);
      window.removeEventListener("blur", finishRangeSelection);
      window.removeEventListener("click", closeContextMenu);
      window.removeEventListener("wheel", handleWindowWheel, true);
      scrollHost?.ownerDocument.removeEventListener(
        "gesturestart",
        preventBrowserGesture,
        true,
      );
      scrollHost?.ownerDocument.removeEventListener(
        "gesturechange",
        preventBrowserGesture,
        true,
      );
      scrollHost?.ownerDocument.removeEventListener(
        "gestureend",
        preventBrowserGesture,
        true,
      );
      resizeObserver?.disconnect();
      resizeObserver = null;
      if (saveToastTimeout !== null) clearTimeout(saveToastTimeout);
      host.removeEventListener("contextmenu", handleDomContextMenu);
      host.removeEventListener("click", handleDomClick, true);
      host.removeEventListener("dblclick", handleDomDoubleClick);
      host.removeEventListener("pointerdown", handleDomPointerDown);
      scrollHost.removeEventListener("wheel", handleWheel);
      stage?.destroy();
    };
  });

  $effect(() => {
    if (!displaySettingsLoaded) return;
    const serialized = JSON.stringify(displaySettings);
    try {
      localStorage.setItem(annotationDisplaySettingsKey, serialized);
    } catch {
      // 保存できない場合も、現在の画面には設定を反映する。
    }
  });

  async function mountCanvas(isDisposed: () => boolean): Promise<void> {
    const konvaModule = await import("konva");
    if (isDisposed()) return;
    konva = konvaModule.default;
    boxes = structuredClone(document.boxes);
    considerations = structuredClone(initialConsiderations);
    considerationDrafts = {};
    savedBoxIds = new Set((savedPageState?.boxes ?? document.boxes).map((box) => box.boxId));
    const focusedBox = boxes.find((box) => box.boxId === initialSelectedBoxId);
    if (focusedBox !== undefined) {
      displaySettings.sidebarOpen = true;
      if (selectedCategoryKeys !== null) setVisibleCategories([...new Set([...selectedCategoryKeys, ...(focusedBox.categoryIds.length > 0 ? focusedBox.categoryIds : ["__uncategorized__"])])]);
    }
    selectedBoxCandidates = initialSelectedBoxId !== null && boxes.some((box) => box.boxId === initialSelectedBoxId) ? [initialSelectedBoxId] : [];
    groups = structuredClone(document.groups);
    edges = structuredClone(document.edges);
    crossPageRelations = structuredClone(
      initialRelations.filter(
        (relation) =>
          relation.source.taskPageId !== taskPageId ||
          relation.target.taskPageId !== taskPageId,
      ),
    );
    selectedRelationTypeIds = [];
    selectedGroupTypeIds = [];
    currentStateVersion = stateVersion;
    currentScopeFingerprint = scopeFingerprint;
    conflictBlocked = false;
    imageSize = {
      width: document.imageWidth ?? 1200,
      height: document.imageHeight ?? 1600,
    };
    const presentSnapshot = currentEditorSnapshot();
    const savedSnapshot: AnnotationEditorSnapshot = {
      boxes: structuredClone(savedPageState?.boxes ?? document.boxes),
      groups: structuredClone(savedPageState?.groups ?? document.groups),
      relations: structuredClone(savedPageState === undefined ? initialRelations : savedRelations),
    };
    history = createEditorHistory({ presentSnapshot, savedSnapshot });
    // readonly preview は保存対象ではないため、表示内容が保存済み state と異なっても
    // 親 route の未保存遷移ガードへ dirty を通知しない。
    dirty =
      canEdit(workflowStatus, readonly) &&
      (isEditorHistoryDirty(history) || initiallyDirty);
    initializeStage();
    window.addEventListener("keydown", handleKeydown, { capture: true });
    window.addEventListener("pointerup", finishRangeSelection);
    window.addEventListener("pointercancel", finishRangeSelection);
    window.addEventListener("blur", finishRangeSelection);
    window.addEventListener("click", closeContextMenu);
    window.addEventListener("wheel", handleWindowWheel, {
      capture: true,
      passive: false,
    });
    scrollHost.ownerDocument.addEventListener(
      "gesturestart",
      preventBrowserGesture,
      { capture: true, passive: false },
    );
    scrollHost.ownerDocument.addEventListener(
      "gesturechange",
      preventBrowserGesture,
      { capture: true, passive: false },
    );
    scrollHost.ownerDocument.addEventListener(
      "gestureend",
      preventBrowserGesture,
      { capture: true, passive: false },
    );
    onSaveHandle?.(saveAllChanges);
  }

  // Konva nodes are external canvas objects; this effect only pushes Svelte state into them.
  $effect(() => {
    visibleBoxes;
    selectedBoxIds;
    sourceNode;
    categories;
    geometryEditable;
    imageSize;
    editorMode;
    boxDisplayStyle.strokeWidth;
    boxDisplayStyle.fillOpacity;
    syncBoxes();
  });

  // Group and edge nodes are external Konva objects synchronized from Svelte state.
  $effect(() => {
    groups;
    edges;
    boxes;
    groupTypes;
    relationTypes;
    selectedGroupId;
    selectedMemberGroupIds;
    sourceNode;
    selectedGroupMemberBoxIds;
    selectedEdgeId;
    imageSize;
    editorMode;
    scale;
    syncGraph();
  });

  // Cross-page Relation badges are a non-interactive canvas overlay for local box/group nodes.
  $effect(() => {
    crossPageRelations;
    visibleBoxes;
    groups;
    taskPageId;
    editorMode;
    imageSize;
    scale;
    syncCrossPageRelationBadges();
  });

  // This effect is the component boundary notification for dirty state changes.
  $effect(() => {
    onDirtyChange?.(dirty || considerationDirty);
  });

  function initializeStage(): void {
    // Konva stage と layer、画像 node、DOM event を初期化する。画像読み込み後に viewport へ初期 fit する。
    if (konva === null) return;
    stage = new konva.Stage({
      container: host,
      width: imageSize.width * scale,
      height: imageSize.height * scale,
      scaleX: scale,
      scaleY: scale,
    });
    imageLayer = new konva.Layer({ listening: true });
    annotationLayer = new konva.Layer();
    relationBadgeLayer = new konva.Layer({ listening: false });
    selectionLayer = new konva.Layer();
    transformer = new konva.Transformer({
      rotateEnabled: false,
      enabledAnchors: ["top-left", "top-right", "bottom-left", "bottom-right"],
      keepRatio: false,
      flipEnabled: false,
      // 枠線を変形範囲へ含めると、小さい矩形ほど固定側の辺がstroke幅ぶん移動する。
      ignoreStroke: true,
      anchorSize: 16,
      anchorCornerRadius: 8,
      anchorFill: "#ffffff",
      anchorStroke: "#111827",
      anchorStrokeWidth: 2,
      borderStroke: "#111827",
      borderStrokeWidth: 1.5,
    });
    annotationLayer.add(transformer);
    stage.add(imageLayer, annotationLayer, relationBadgeLayer, selectionLayer);

    const image = new Image();
    // canvas pixel を E2E で検証できるよう、同一配信元画像でも CORS 汚染を避ける設定を明示する。
    image.crossOrigin = "anonymous";
    image.onload = () => {
      imageSize = {
        width: image.naturalWidth,
        height: image.naturalHeight,
      };
      if (konva === null) return;
      imageNode = new konva.Image({
        image,
        width: imageSize.width,
        height: imageSize.height,
      });
      imageNode.on("pointerdown", startRangeSelection);
      imageLayer?.add(imageNode);
      fitImageToViewport();
      syncBoxes();
      canvasReady = true;
    };
    image.src = document.imageUrl;
    host.addEventListener("contextmenu", handleDomContextMenu);
    host.addEventListener("click", handleDomClick, true);
    host.addEventListener("dblclick", handleDomDoubleClick);
    host.addEventListener("pointerdown", handleDomPointerDown);
    scrollHost.addEventListener("wheel", handleWheel, { passive: false });
    resizeObserver = new ResizeObserver(() => {
      if (fitToViewport) fitImageToViewport();
      else resizeStage();
    });
    resizeObserver.observe(scrollHost);
  }

  function syncBoxes(): void {
    // Svelte の box 状態を Konva Rect 群へ反映する。削除済み node の破棄と選択 transformer の更新もここで行う。
    if (annotationLayer === null || transformer === null) return;
    const existingIds = visibleBoxIds;
    for (const [boxId, node] of boxNodes) {
      if (!existingIds.has(boxId)) {
        node.destroy();
        boxNodes.delete(boxId);
      }
    }

    const renderBoxes = buildAnnotationRenderBoxes({
      boxes: visibleBoxes,
      categories,
      imageSize,
      selectedBoxIds,
      selectedGroupMemberBoxIds,
      sourceBoxId: sourceNode?.nodeType === "box" ? sourceNode.boxId : null,
      dimUnselected: editorMode === "graph",
      geometryEditable,
      strokeWidth: boxDisplayStyle.strokeWidth,
      fillOpacity: boxDisplayStyle.fillOpacity,
    });
    for (const { box, attrs } of renderBoxes) {
      let node = boxNodes.get(box.boxId);
      if (node === undefined) {
        if (konva === null) return;
        node = new konva.Rect({
          draggable: geometryEditable,
          strokeWidth: 2,
          strokeScaleEnabled: false,
          listening: true,
        });
        node.on("click tap", (event: Konva.KonvaEventObject<MouseEvent>) => {
          if (event.type === "click" && event.evt.button !== 0) return;
          if (event.evt.ctrlKey) return;
          handleBoxNodeClick(box.boxId, event.evt.shiftKey);
        });
        node.on("contextmenu", (event: Konva.KonvaEventObject<MouseEvent>) => {
          event.evt.preventDefault();
          selectBoxForContextMenu(box.boxId, event.evt.shiftKey && !event.evt.ctrlKey);
          openContextMenu(
            event.evt.clientX,
            event.evt.clientY,
            event.evt.ctrlKey && event.evt.shiftKey ? "categories" : event.evt.shiftKey ? "alias" : "category",
          );
        });
        node.on("pointerenter", (event: Konva.KonvaEventObject<PointerEvent>) =>
          showHoverCard(box.boxId, event.evt.clientX, event.evt.clientY),
        );
        node.on("pointermove", (event: Konva.KonvaEventObject<PointerEvent>) =>
          showHoverCard(box.boxId, event.evt.clientX, event.evt.clientY),
        );
        node.on("pointerleave", () => hideHoverCard(box.boxId));
        node.on("dragend", () => applyNodeGeometry(box.boxId));
        node.on("transformend", () => applyNodeGeometry(box.boxId));
        annotationLayer.add(node);
        boxNodes.set(box.boxId, node);
      }
      node.setAttrs(attrs);
      node.moveToTop();
      if (selectedBoxIds.includes(box.boxId)) node.moveToTop();
    }

    transformer.nodes(
      selectedBoxIds
        .map((boxId: string) => boxNodes.get(boxId))
        .filter(
          (node: Konva.Rect | undefined): node is Konva.Rect =>
            node !== undefined,
        ),
    );
    transformer.visible(geometryEditable && selectedBoxIds.length > 0);
    // box の moveToTop 後でも resize handle が必ず全矩形より前面に残るよう描画順を戻す。
    transformer.moveToTop();
    annotationLayer.batchDraw();
  }

  function syncGraph(): void {
    // graph mode の group 枠線と edge 矢印を Konva node と同期する。region mode では非表示にして描画だけ止める。
    if (annotationLayer === null || konva === null) return;
    if (editorMode !== "graph") {
      for (const node of groupNodes.values())
        node.setAttrs({ visible: false, listening: false });
      for (const node of edgeNodes.values())
        node.setAttrs({ visible: false, listening: false });
      annotationLayer.batchDraw();
      return;
    }
    const groupBounds = buildGroupBounds(boxes, groups, imageSize);
    const existingGroupIds = new Set(
      groups.map((group: AnnotationGraphGroup) => group.groupId),
    );
    for (const [groupId, node] of groupNodes) {
      if (!existingGroupIds.has(groupId)) {
        node.destroy();
        groupNodes.delete(groupId);
      }
    }
    for (const group of groups) {
      const bounds = groupBounds.get(group.groupId);
      if (bounds === undefined) continue;
      let node = groupNodes.get(group.groupId);
      if (node === undefined) {
        node = new konva.Rect({
          listening: true,
          dash: [8, 5],
          strokeWidth: 3,
        });
        node.on("click tap", (event: Konva.KonvaEventObject<MouseEvent>) =>
          selectGroup(group.groupId, event.evt.shiftKey),
        );
        node.on("pointerenter", (event: Konva.KonvaEventObject<PointerEvent>) =>
          showGraphHover(
            "group",
            group.groupId,
            event.evt.clientX,
            event.evt.clientY,
          ),
        );
        node.on("pointermove", (event: Konva.KonvaEventObject<PointerEvent>) =>
          showGraphHover(
            "group",
            group.groupId,
            event.evt.clientX,
            event.evt.clientY,
          ),
        );
        node.on("pointerleave", () => hideGraphHover("group", group.groupId));
        annotationLayer.add(node);
        groupNodes.set(group.groupId, node);
      }
      const groupColor = graphElementColor(
        group.groupTypeIds,
        groupTypes,
        groupTypeCompositeColors,
        groupTypeColorDefaults,
      );
      const selected =
        selectedGroupId === group.groupId ||
        selectedMemberGroupIds.includes(group.groupId);
      const sourceGroup = isSourceGroupId(group.groupId);
      node.setAttrs({
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        stroke: sourceGroup ? "#dc2626" : groupColor,
        fill: sourceGroup ? "rgba(220, 38, 38, 0.06)" : undefined,
        dash: selected || sourceGroup ? [] : [8 / scale, 5 / scale],
        strokeWidth: (sourceGroup ? 6 : selected ? 5 : 4) / scale,
        visible: true,
        listening: true,
      });
      node.moveToTop();
    }

    const existingEdgeIds = new Set(
      edges.map((edge: AnnotationGraphEdge) => edge.edgeId),
    );
    for (const [edgeId, node] of edgeNodes) {
      if (!existingEdgeIds.has(edgeId)) {
        node.destroy();
        edgeNodes.delete(edgeId);
      }
    }
    for (const edge of edges) {
      const source = nodeCenter(edge.source, boxes, groupBounds, imageSize);
      const target = nodeCenter(edge.target, boxes, groupBounds, imageSize);
      if (source === null || target === null) continue;
      let node = edgeNodes.get(edge.edgeId);
      if (node === undefined) {
        node = new konva.Arrow({
          listening: true,
          points: [0, 0, 1, 1],
        });
        node.on("click tap", () => selectEdge(edge.edgeId));
        node.on("pointerenter", (event: Konva.KonvaEventObject<PointerEvent>) =>
          showGraphHover(
            "edge",
            edge.edgeId,
            event.evt.clientX,
            event.evt.clientY,
          ),
        );
        node.on("pointermove", (event: Konva.KonvaEventObject<PointerEvent>) =>
          showGraphHover(
            "edge",
            edge.edgeId,
            event.evt.clientX,
            event.evt.clientY,
          ),
        );
        node.on("pointerleave", () => hideGraphHover("edge", edge.edgeId));
        annotationLayer.add(node);
        edgeNodes.set(edge.edgeId, node);
      }
      const edgeColor = graphElementColor(
        edge.relationTypeIds,
        relationTypes,
        relationTypeCompositeColors,
        relationTypeColorDefaults,
      );
      node.setAttrs({
        points: [source.x, source.y, target.x, target.y],
        stroke: edgeColor,
        fill: edgeColor,
        ...buildAnnotationEdgeRenderAttrs(scale, selectedEdgeId === edge.edgeId),
        visible: true,
        listening: true,
      });
      node.moveToTop();
    }
    annotationLayer.batchDraw();
  }

  function syncCrossPageRelationBadges(): void {
    if (relationBadgeLayer === null || konva === null) return;
    const badges: Array<{
      key: string;
      count: number;
      x: number;
      y: number;
    }> = [];

    for (const box of visibleBoxes) {
      const count = localCrossPageRelationCounts.box.get(box.boxId);
      if (count === undefined) continue;
      const bounds = annotationBoxPixelRect(box, imageSize);
      badges.push({
        key: `box:${box.boxId}`,
        count,
        x: bounds.x + bounds.width,
        y: bounds.y,
      });
    }

    if (editorMode === "graph") {
      const groupBounds = buildGroupBounds(boxes, groups, imageSize);
      for (const group of groups) {
        const count = localCrossPageRelationCounts.group.get(group.groupId);
        const bounds = groupBounds.get(group.groupId);
        if (count === undefined || bounds === undefined) continue;
        badges.push({
          key: `group:${group.groupId}`,
          count,
          x: bounds.x + bounds.width,
          y: bounds.y,
        });
      }
    }

    const currentBadgeKeys = new Set(badges.map((badge) => badge.key));
    for (const [key, node] of relationBadgeNodes) {
      if (currentBadgeKeys.has(key)) continue;
      node.destroy();
      relationBadgeNodes.delete(key);
    }

    for (const badge of badges) {
      let node = relationBadgeNodes.get(badge.key);
      if (node === undefined) {
        node = new konva.Label({ listening: false, opacity: 0.88 });
        node.add(
          new konva.Tag({
            fill: "#334155",
            stroke: "rgba(255, 255, 255, 0.82)",
            strokeWidth: 1,
            cornerRadius: 3,
          }),
        );
        node.add(
          new konva.Text({
            fill: "#ffffff",
            fontFamily: "ui-sans-serif, system-ui, sans-serif",
            fontSize: 9,
            fontStyle: "bold",
            padding: 2,
          }),
        );
        relationBadgeLayer.add(node);
        relationBadgeNodes.set(badge.key, node);
      }
      node.getText().text(String(badge.count));
      node.setAttrs({
        x: Math.max(badge.x, node.width() / scale),
        y: badge.y,
        offsetX: node.width(),
        scaleX: 1 / scale,
        scaleY: 1 / scale,
        visible: true,
      });
      node.moveToTop();
    }
    relationBadgeLayer.batchDraw();
  }

  function createBoxAtPointer(): void {
    // 現在の pointer 位置に、コピー済み template または既定カテゴリを使って新規 box を作る。
    const point = normalizedPointer();
    if (point === null) return;
    const template =
      copiedTemplate ??
      buildAnnotationBoxTemplateFromSelection(selectedBoxes[0] ?? null);
    const box: AnnotationBox = {
      boxId: crypto.randomUUID(),
      xyxyNormalized: pointToNormalizedBox(
        point,
        template?.widthNormalized ?? 0.16,
        template?.heightNormalized ?? 0.08,
      ),
      categoryIds:
        template === null || template === undefined
          ? categories
              .filter((category: AnnotationCategory) => category.isSelectable)
              .slice(0, 1)
              .map((category: AnnotationCategory) => category.id)
          : [...template.categoryIds],
      confidence: 1,
      text: null,
    };
    boxes = addEditorBox(currentEditorSnapshot(), box).boxes;
    selectedBoxCandidates = [box.boxId];
    markDirty();
  }

  function applyNodeGeometry(boxId: string): void {
    // preview 画面では一時的な geometry 操作だけ許可し、editor history は編集可能タスクのときだけ更新する。
    const node = boxNodes.get(boxId);
    if (node === undefined) return;
    const before = boxes.find(
      (box: AnnotationBox) => box.boxId === boxId,
    )?.xyxyNormalized;
    if (before === undefined) return;
    const after = scaledImageRectToNormalizedBox(
      {
        x: node.x(),
        y: node.y(),
        width: node.width(),
        height: node.height(),
        scaleX: node.scaleX(),
        scaleY: node.scaleY(),
      },
      imageSize,
    );
    node.scale({ x: 1, y: 1 });
    boxes = transformEditorBox(currentEditorSnapshot(), boxId, after).boxes;
    if (editable) markDirty();
  }

  function moveSelectedBoxesByArrowKey(event: KeyboardEvent): boolean {
    // フォーム入力中を除き、選択 box を矢印キーで画像内に収まる範囲だけ移動する。
    if (
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      !geometryEditable ||
      selectedBoxIds.length === 0 ||
      isEditableEventTarget(event.target)
    )
      return false;
    const stepPx = event.shiftKey ? 10 : 1;
    const delta = arrowKeyDelta(event.key, stepPx);
    if (delta === null) return false;
    event.preventDefault();
    event.stopPropagation();
    const movedBoxes = moveSelectedBoxesWithinImage(boxes, selectedBoxIds, {
      x: delta.x / imageSize.width,
      y: delta.y / imageSize.height,
    });
    if (movedBoxes === boxes) return true;
    boxes = movedBoxes;
    markDirty();
    return true;
  }

  function arrowKeyDelta(
    key: string,
    stepPx: number,
  ): { x: number; y: number } | null {
    if (key === "ArrowLeft") return { x: -stepPx, y: 0 };
    if (key === "ArrowRight") return { x: stepPx, y: 0 };
    if (key === "ArrowUp") return { x: 0, y: -stepPx };
    if (key === "ArrowDown") return { x: 0, y: stepPx };
    return null;
  }

  function isEditableEventTarget(target: EventTarget | null): boolean {
    return (
      target instanceof HTMLElement &&
      (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
        target.isContentEditable)
    );
  }

  function handleBoxNodeClick(boxId: string, additive: boolean): void {
    // graph の endpoint 選択中は box click を node 選択として扱い、それ以外は通常の box 選択に戻す。
    if (
      editorMode === "graph" &&
      graphPanelTab === "relations" &&
      (sourceNode !== null || edgeEndpointEditMode !== null)
    ) {
      selectGraphNode({ nodeType: "box", boxId });
      return;
    }
    selectBox(boxId, additive);
  }

  function selectBox(boxId: string, additive: boolean): void {
    // group tab で選択済み group があるときだけ、通常の box 選択を member 候補選択として扱う。
    const selectingGroupMemberCandidate =
      editorMode === "graph" &&
      graphPanelTab === "groups" &&
      selectedGroupId !== null;
    if (!selectingGroupMemberCandidate) {
      selectedGroupId = null;
      selectedMemberGroupIds = [];
    }
    selectedEdgeId = null;
    edgeEndpointEditMode = null;
    resetVlmCandidateState();
    selectedBoxCandidates = additive
      ? selectedBoxIds.includes(boxId)
        ? selectedBoxIds.filter((id: string) => id !== boxId)
        : [...selectedBoxIds, boxId]
      : [boxId];
  }

  function selectBoxForContextMenu(boxId: string, additive: boolean): void {
    // 選択済みの矩形では複数選択を維持し、context menuを一括操作に使えるようにする。
    if (!selectedBoxIds.includes(boxId)) selectBox(boxId, additive);
  }

  function selectGraphNode(node: AnnotationGraphNode): void {
    // 選択 node を edge endpoint の差し替え、または source から target への edge 作成に使う。
    if (selectedEdgeId !== null && edgeEndpointEditMode !== null) {
      replaceSelectedEdgeEndpoint(edgeEndpointEditMode, node);
      return;
    }
    selectedEdgeId = null;
    edgeEndpointEditMode = null;
    selectedGroupId = node.nodeType === "group" ? node.groupId : null;
    selectedBoxCandidates = node.nodeType === "box" ? [node.boxId] : [];
    if (!graphEditable || sourceNode === null) return;
    const source = sourceNode;
    if (source === null || nodeKey(source) === nodeKey(node)) return;
    if (
      edges.some(
        (edge: AnnotationGraphEdge) =>
          nodeKey(edge.source) === nodeKey(source) &&
          nodeKey(edge.target) === nodeKey(node) &&
          graphTypeKey(edge.relationTypeIds) === "",
      )
    ) {
      sourceNode = null;
      resetVlmCandidateState();
      return;
    }
    const edge: AnnotationGraphEdge = {
      edgeId: crypto.randomUUID(),
      relationTypeIds: [],
      source,
      target: node,
    };
    edges = [...edges, edge];
    selectedEdgeId = edge.edgeId;
    sourceNode = null;
    resetVlmCandidateState();
    if (editable) markDirty();
  }

  function selectGroup(groupId: string, additive = false): void {
    // group を member として追加するときは、矩形追加と同じく canvas/list 上の候補を直接選ぶ。
    if (additive) {
      const alreadySelected = selectedMemberGroupIds.includes(groupId);
      if (!alreadySelected) {
        if (selectedGroupId !== null) {
          if (
            selectedGroupId === groupId ||
            !canAddGroupMember(selectedGroupId, groupId)
          )
            return;
        } else if (
          !canCreateGroupWithMembers(groups, [
            ...selectedMemberGroupIds,
            groupId,
          ])
        ) {
          return;
        }
      }
      toggleMemberGroup(groupId);
      return;
    }
    if (
      graphPanelTab === "relations" &&
      (sourceNode !== null || edgeEndpointEditMode !== null)
    ) {
      selectGraphNode({ nodeType: "group", groupId });
      return;
    }
    if (
      graphPanelTab === "groups" &&
      selectedGroupId !== null &&
      selectedGroupId !== groupId
    ) {
      if (
        canAddGroupMember(selectedGroupId, groupId) ||
        selectedMemberGroupIds.includes(groupId)
      )
        toggleMemberGroup(groupId);
      return;
    }

    selectedEdgeId = null;
    edgeEndpointEditMode = null;
    if (graphPanelTab !== "relations") sourceNode = null;
    resetVlmCandidateState();
    selectedGroupId = groupId;
    selectedBoxCandidates = [];
    selectedMemberGroupIds = [];
    const group = groups.find(
      (item: AnnotationGraphGroup) => item.groupId === groupId,
    );
    if (group !== undefined) {
      selectedGroupTypeIds = group.groupTypeIds;
    }
  }

  function markSelectedNodeAsSource(): void {
    // 現在選択中の box/group を edge 作成の source として保持し、既存 edge 選択は解除する。
    if (!graphEditable || selectedSourceCandidate === null) return;
    selectedEdgeId = null;
    edgeEndpointEditMode = null;
    sourceNode = selectedSourceCandidate;
    resetVlmCandidateState();
  }

  function selectEdge(edgeId: string): void {
    // edge を選択し、endpoint の box/group も選択状態にして側 panel と canvas の表示を揃える。
    selectedEdgeId = edgeId;
    const edge = edges.find(
      (item: AnnotationGraphEdge) => item.edgeId === edgeId,
    );
    if (edge !== undefined) {
      selectedRelationTypeIds = edge.relationTypeIds;
      selectedBoxCandidates = [edge.source, edge.target]
        .filter(
          (node): node is { nodeType: "box"; boxId: string } =>
            node.nodeType === "box",
        )
        .map((node) => node.boxId);
      selectedMemberGroupIds = [edge.source, edge.target]
        .filter(
          (node): node is { nodeType: "group"; groupId: string } =>
            node.nodeType === "group",
        )
        .map((node) => node.groupId);
    } else {
      selectedBoxCandidates = [];
      selectedMemberGroupIds = [];
    }
    selectedGroupId = null;
    sourceNode = null;
    edgeEndpointEditMode = null;
    resetVlmCandidateState();
  }

  function applyCategory(categoryId: string): void {
    applyCategories([categoryId]);
  }

  function applyAlias(categoryIds: string[]): void {
    applyCategories(categoryIds);
  }

  function categoriesForAlias(
    alias: AnnotationCategoryAlias,
  ): AnnotationCategory[] {
    const categoryIds = new Set(alias.categoryIds);
    return categories.filter((category: AnnotationCategory) =>
      categoryIds.has(category.id),
    );
  }

  function toggleCategory(categoryId: string): void {
    if (!editable || contextMenu?.mode !== "categories") return;
    // メニューを開いた矩形を対象に保ち、カテゴリ変更で非表示になっても操作を続けられるようにする。
    boxes = toggleBoxCategory(boxes, contextMenu.boxIds, categoryId);
    markDirty();
  }

  function isAliasAppliedToSelection(
    alias: AnnotationCategoryAlias,
  ): boolean {
    const aliasCategoryIds = new Set(alias.categoryIds);
    return (
      contextMenuBoxes.length > 0 &&
      contextMenuBoxes.every((box: AnnotationBox) => {
        const boxCategoryIds = new Set(box.categoryIds);
        return (
          boxCategoryIds.size === aliasCategoryIds.size &&
          [...boxCategoryIds].every((categoryId: string) =>
            aliasCategoryIds.has(categoryId),
          )
        );
      })
    );
  }

  function applyCategories(categoryIds: string[]): void {
    // 選択 box 群へ同じカテゴリ集合を適用し、変更全体を一つの editor history entry にする。
    const targetIds = contextMenu?.boxIds ?? selectedBoxIds;
    if (!editable || targetIds.length === 0) return;
    const afterCategoryIds = [...new Set(categoryIds)].filter(
      (categoryId) => categoryId !== "",
    );
    if (afterCategoryIds.length === 0) return;
    boxes = boxes.map((box: AnnotationBox) =>
      targetIds.includes(box.boxId)
        ? { ...box, categoryIds: afterCategoryIds }
        : box,
    );
    contextMenu = null;
    markDirty();
  }

  function updateBoxText(boxId: string, value: string): void {
    if (!editable || selectedBoxIds.length !== 1 || selectedBoxIds[0] !== boxId)
      return;
    const box = boxes.find((candidate) => candidate.boxId === boxId);
    if (box === undefined || (box.text ?? "") === value) return;
    boxes = boxes.map((candidate) =>
      candidate.boxId === boxId
        ? { ...candidate, text: value === "" ? null : value }
        : candidate,
    );
    markDirty();
  }

  function copySelectedTemplate(): void {
    copiedTemplate = buildAnnotationBoxTemplateFromSelection(
      selectedBoxes[0] ?? null,
    );
  }

  function deleteSelected(): void {
    // region mode の選択 box を削除する。参照している edge/group は同時に整理し、空 group も落とす。
    if (!editable) return;
    if (editorMode === "graph") {
      deleteSelectedGraphElement();
      return;
    }
    if (selectedBoxIds.length === 0) return;
    const deletedBoxIds = new Set(selectedBoxIds);
    const currentSnapshot = currentEditorSnapshot();
    const nextSnapshot = removeEditorBoxes(currentSnapshot, taskPageId ?? "", deletedBoxIds);
    const hasGraphReferences =
      edges.some(
        (edge: AnnotationGraphEdge) =>
          nodeReferencesBox(edge.source, deletedBoxIds) ||
          nodeReferencesBox(edge.target, deletedBoxIds),
      ) ||
      groups.some((group: AnnotationGraphGroup) =>
        group.members.some(
          (member) =>
            member.memberType === "box" &&
            deletedBoxIds.has(member.memberBoxId),
        ),
      ) ||
      crossPageRelations.some((relation) =>
        relationReferencesCurrentNodes(relation, deletedBoxIds, new Set()),
      );
    // 参照付き box の削除は Relation/group も同時に消えるため、件数と相手 page を示して確認する。
    if (hasGraphReferences) {
      const remainingGroupIds = new Set(nextSnapshot.groups.map((group) => group.groupId));
      const remainingRelationIds = new Set(nextSnapshot.relations.map((relation) => relation.relationId));
      const deletedRelations = currentSnapshot.relations.filter((relation) => !remainingRelationIds.has(relation.relationId));
      const deletedCrossRelations = deletedRelations.filter((relation) => relation.source.taskPageId !== relation.target.taskPageId);
      const remotePageIds = new Set(deletedCrossRelations.flatMap((relation) => [relation.source.taskPageId, relation.target.taskPageId]).filter((pageId) => pageId !== taskPageId));
      const remotePages = [...remotePageIds].map((pageId) => {
        const page = taskPages.find((candidate) => candidate.id === pageId);
        return page === undefined ? pageId : `P${page.taskPageOrder} ${page.fileName}`;
      });
      const confirmation = messages.graphDeleteBoxReferencesConfirm
        .replace("{boxCount}", String(deletedBoxIds.size))
        .replace("{groupCount}", String(groups.filter((group) => !remainingGroupIds.has(group.groupId)).length))
        .replace("{relationCount}", String(deletedRelations.length))
        .replace("{crossRelationCount}", String(deletedCrossRelations.length))
        .replace("{pages}", remotePages.length === 0 ? "-" : remotePages.join(", "));
      if (!window.confirm(confirmation)) return;
    }
    restoreEditorSnapshot(nextSnapshot);
    if (hoveredBox !== null && selectedBoxIds.includes(hoveredBox.boxId))
      hoveredBox = null;
    selectedBoxCandidates = [];
    markDirty();
  }

  async function applySavedState(
    result: AnnotationSaveResponse,
    sentSnapshot: AnnotationEditorSnapshot,
  ): Promise<void> {
    // 送信したsnapshotだけを保存済みとし、応答待ち中の追加編集を維持する。
    currentStateVersion = result.stateVersion;
    savedBoxIds = new Set(sentSnapshot.boxes.map((box) => box.boxId));
    considerations = considerations.filter((record) => savedBoxIds.has(record.boxId));
    currentScopeFingerprint = result.scopeFingerprint;
    if (history !== null) history = markEditorHistorySaved(history, sentSnapshot);
    dirty = history === null ? false : isEditorHistoryDirty(history);
    if (result.unchanged) {
      notice = messages.unchanged;
    } else {
      notice = null;
      if (!considerationDirty) showSaveToast();
    }
    if (onSaveSuccess !== undefined) {
      finalizingSave = true;
      try {
        await onSaveSuccess(result, dirty);
      } finally {
        finalizingSave = false;
      }
    }
  }

  function updateConsiderationDraft(boxId: string, memo: string | null): void {
    if (!considerationEditable || considerationSaveStatus === "loading") return;
    const next = { ...considerationDrafts, [boxId]: memo };
    if (memo === (considerations.find((record) => record.boxId === boxId)?.memo ?? null)) delete next[boxId];
    considerationDrafts = next;
    considerationError = null;
    considerationSaveStatus = "idle";
  }

  function saveAllChanges(): Promise<boolean> {
    if (readonly || conflictBlocked) return Promise.resolve(false);
    if (pendingSaveAll !== null) return pendingSaveAll;
    pendingSaveAll = persistAllChanges().finally(() => { pendingSaveAll = null; });
    return pendingSaveAll;
  }

  async function persistAllChanges(): Promise<boolean> {
    considerationSaveStatus = "loading";
    considerationError = null;
    let completed = false;
    let wroteConsideration = false;
    try {
      while (true) {
        // 新規矩形も先に注釈として保存する。完了済みタスクでは検討情報だけを更新する。
        if (dirty && !await save()) return false;
        const pending = Object.entries(considerationDrafts).find(([boxId]) => boxes.some((box) => box.boxId === boxId));
        if (pending === undefined) break;
        const [boxId, memo] = pending;
        if (!considerationEditable || taskId === undefined || taskPageId === undefined || !savedBoxIds.has(boxId)) throw new Error(messages.considerationBoxMissing);
        const current = considerations.find((record) => record.boxId === boxId);
        let response: Response;
        let body: unknown;
        try {
          response = await fetch(resolve("/api/tasks/[taskId]/pages/[taskPageId]/boxes/[boxId]/consideration", { taskId, taskPageId, boxId }), {
            method: "PUT", headers: { "content-type": "application/json" },
            body: JSON.stringify({ memo, baseFingerprint: current?.fingerprint ?? emptyConsiderationFingerprint }),
          });
          body = await response.json();
        } catch {
          throw new Error(messages.considerationSaveFailed);
        }
        if (!response.ok) throw new Error(parseAnnotationSaveError(body) ?? messages.considerationSaveFailed);
        const result = parseConsiderationResponse(body, boxId);
        if (result === null) throw new Error(messages.considerationSaveFailed);
        considerations = considerations.filter((record) => record.boxId !== boxId);
        if (result.consideration !== null) considerations = [...considerations, result.consideration];
        const next = { ...considerationDrafts };
        if (next[boxId] === memo) delete next[boxId];
        considerationDrafts = next;
        wroteConsideration = true;
      }
      completed = true;
      if (wroteConsideration) showSaveToast();
      return true;
    } catch (caught) {
      considerationError = caught instanceof Error && caught.message !== "" ? caught.message : messages.considerationSaveFailed;
      return false;
    } finally {
      considerationSaveStatus = completed ? "success" : "error";
    }
  }

  function currentEditorSnapshot(): AnnotationEditorSnapshot {
    const currentPageId = taskPageId ?? "";
    return {
      boxes: structuredClone(boxes),
      groups: structuredClone(groups),
      relations: [
        ...edges.map((edge): AnnotationRelation => ({
          relationId: edge.edgeId,
          relationTypeIds: [...edge.relationTypeIds],
          source: {
            taskPageId: currentPageId,
            nodeType: edge.source.nodeType,
            nodeId: edge.source.nodeType === "box" ? edge.source.boxId : edge.source.groupId,
          },
          target: {
            taskPageId: currentPageId,
            nodeType: edge.target.nodeType,
            nodeId: edge.target.nodeType === "box" ? edge.target.boxId : edge.target.groupId,
          },
        })),
        ...structuredClone(crossPageRelations),
      ],
    };
  }

  function restoreEditorSnapshot(snapshot: AnnotationEditorSnapshot): void {
    boxes = structuredClone(snapshot.boxes);
    groups = structuredClone(snapshot.groups);
    const currentPageId = taskPageId ?? "";
    edges = snapshot.relations
      .filter((relation) => relation.source.taskPageId === currentPageId && relation.target.taskPageId === currentPageId)
      .map((relation): AnnotationGraphEdge => ({
        edgeId: relation.relationId,
        relationTypeIds: [...relation.relationTypeIds],
        source: relation.source.nodeType === "box" ? { nodeType: "box", boxId: relation.source.nodeId } : { nodeType: "group", groupId: relation.source.nodeId },
        target: relation.target.nodeType === "box" ? { nodeType: "box", boxId: relation.target.nodeId } : { nodeType: "group", groupId: relation.target.nodeId },
      }));
    crossPageRelations = structuredClone(snapshot.relations.filter((relation) => relation.source.taskPageId !== currentPageId || relation.target.taskPageId !== currentPageId));
    clearSelection();
  }

  function undo(): void {
    if (history === null || history.past.length === 0) return;
    history = undoEditorHistory(history);
    restoreEditorSnapshot(history.present);
    dirty = isEditorHistoryDirty(history);
    notice = messages.undo;
  }

  function redo(): void {
    if (history === null || history.future.length === 0) return;
    history = redoEditorHistory(history);
    restoreEditorSnapshot(history.present);
    dirty = isEditorHistoryDirty(history);
    notice = messages.redo;
  }

  function keepConflictingEdits(): void {
    conflictDialog.close();
  }

  async function discardConflictingEdits(): Promise<void> {
    if (!window.confirm(messages.discardReloadConfirm)) return;
    conflictDialog.close();
    await onConflictReload?.();
  }

  function showSaveToast(): void {
    if (saveToastTimeout !== null) clearTimeout(saveToastTimeout);
    if (!saveToast.matches(":popover-open")) saveToast.showPopover();
    saveToastTimeout = setTimeout(() => {
      if (saveToast.matches(":popover-open")) saveToast.hidePopover();
      saveToastTimeout = null;
    }, 3000);
  }

  function closeSaveToast(): void {
    if (saveToastTimeout !== null) clearTimeout(saveToastTimeout);
    saveToastTimeout = null;
    if (saveToast.matches(":popover-open")) saveToast.hidePopover();
  }

  function handleKeydown(event: KeyboardEvent): void {
    // 保存、削除、移動、ズーム、ページ移動の keyboard shortcut を canvas 状態に応じて dispatch する。
    // modal dialog 内の key 操作は native dialog と各入力へ委ね、背後の canvas command を発火しない。
    if (
      event.target instanceof Element &&
      event.target.closest("dialog[open]") !== null
    )
      return;
    if (contextMenu !== null && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      contextMenu = null;
      return;
    }
    const isPrimarySave =
      (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s";
    if (isPrimarySave) {
      event.preventDefault();
      event.stopPropagation();
      void saveAllChanges();
      return;
    }
    if (
      event.target instanceof Node &&
      contextMenuElement?.contains(event.target)
    )
      return;
    if (
      (event.key === "Backspace" || event.key === "Delete") &&
      editorMode === "graph" &&
      (selectedEdgeId !== null || selectedGroupId !== null) &&
      graphEditable &&
      !isEditableEventTarget(event.target)
    ) {
      event.preventDefault();
      event.stopPropagation();
      deleteSelectedGraphElement();
      return;
    }
    if (moveSelectedBoxesByArrowKey(event)) return;
    const command = buildAnnotationCommandFromKeyboard({
      key: event.key,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      targetTagName:
        event.target instanceof HTMLElement ? event.target.tagName : null,
      targetIsContentEditable:
        event.target instanceof HTMLElement && event.target.isContentEditable,
      selectedBoxCount: selectedBoxIds.length,
      workflowStatus,
      readonly,
      dirty,
      canUndo: (history?.past.length ?? 0) > 0,
      canRedo: (history?.future.length ?? 0) > 0,
    });
    if (command === null) return;
    event.preventDefault();
    event.stopPropagation();
    if (command.code === "category.toggleAllVisibility") {
      if (!event.repeat) setVisibleCategories(allCategoriesSelected ? [] : null);
      return;
    }
    if (command.code === "annotation.save") void saveAllChanges();
    if (command.code === "annotation.undo") undo();
    if (command.code === "annotation.redo") redo();
    if (command.code === "box.copySelectedTemplate") copySelectedTemplate();
    if (command.code === "box.deleteSelected") deleteSelected();
    if (command.code === "selection.clear") clearSelection();
    if (command.code === "viewport.zoomIn")
      setScaleAroundViewportCenter(scale * 1.25);
    if (command.code === "viewport.zoomOut")
      setScaleAroundViewportCenter(scale / 1.25);
    if (command.code === "viewport.reset") setScaleAroundViewportCenter(1);
    if (command.code === "page.goPrevious") onPageNavigate?.("previous");
    if (command.code === "page.goNext") onPageNavigate?.("next");
  }

  function startRangeSelection(): void {
    // 画像上の pointer 開始位置を保持し、範囲選択用の一時 Rect を selection layer に作る。
    const point = normalizedPointer();
    if (point === null) return;
    rangeStart = point;
    selectionRect?.destroy();
    if (konva === null) return;
    selectionRect = new konva.Rect({
      stroke: "#0f766e",
      dash: [6, 4],
      listening: false,
    });
    selectionLayer?.add(selectionRect);
    stage?.on("pointermove", updateRangeSelection);
  }

  function updateRangeSelection(): void {
    // pointer 移動に合わせて選択範囲 Rect を更新し、どの方向にドラッグしても正の幅高さで表示する。
    if (rangeStart === null || selectionRect === null) return;
    const point = normalizedPointer();
    if (point === null) return;
    selectionRect.setAttrs({
      x: Math.min(rangeStart.x, point.x) * imageSize.width,
      y: Math.min(rangeStart.y, point.y) * imageSize.height,
      width: Math.abs(point.x - rangeStart.x) * imageSize.width,
      height: Math.abs(point.y - rangeStart.y) * imageSize.height,
    });
    selectionLayer?.batchDraw();
  }

  function finishRangeSelection(): void {
    // pointer up/cancel/blur で範囲選択を確定し、交差する box を選択して一時 Rect を破棄する。
    if (rangeStart === null) return;
    const point = normalizedPointer();
    if (point !== null)
      selectedBoxCandidates = retrieveBoxesIntersectingRange(visibleBoxes, {
        x1: rangeStart.x,
        y1: rangeStart.y,
        x2: point.x,
        y2: point.y,
      });
    rangeStart = null;
    selectionRect?.destroy();
    selectionRect = null;
    stage?.off("pointermove", updateRangeSelection);
    selectionLayer?.batchDraw();
  }

  function normalizedPointer(): { x: number; y: number } | null {
    const pointer = stage?.getPointerPosition();
    if (pointer === undefined || pointer === null) return null;
    return {
      x: pointer.x / (imageSize.width * scale),
      y: pointer.y / (imageSize.height * scale),
    };
  }

  function setScale(nextScale: number): void {
    scale = Math.min(maximumScale, Math.max(minimumScale, nextScale));
    resizeStage();
  }

  function setScaleAroundViewportCenter(nextScale: number): void {
    const rect = scrollHost.getBoundingClientRect();
    setScaleAtClientPoint(
      nextScale,
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
    );
  }

  function setScaleAtClientPoint(
    nextScale: number,
    clientX: number,
    clientY: number,
  ): void {
    // 指定した画面座標の画像上の位置を保ったまま scale を変え、ズーム時の視点ずれを抑える。
    const rect = scrollHost.getBoundingClientRect();
    const pointerX = clientX - rect.left;
    const pointerY = clientY - rect.top;
    const imageX =
      (scrollHost.scrollLeft + pointerX - horizontalMargin()) / scale;
    const imageY = (scrollHost.scrollTop + pointerY - verticalMargin()) / scale;
    fitToViewport = false;
    setScale(nextScale);
    scrollHost.scrollLeft = imageX * scale + horizontalMargin() - pointerX;
    scrollHost.scrollTop = imageY * scale + verticalMargin() - pointerY;
  }

  function fitImageToViewport(): void {
    // 実画像の読み込みと表示領域の確定を待ち、各辺の小さな固定余白を残して全体を収める。
    if (scrollHost === undefined || imageNode === null) return;
    const nextScale = imageScaleToFit(
      imageSize,
      { width: scrollHost.clientWidth, height: scrollHost.clientHeight },
      fitViewportMargin,
    );
    if (nextScale === null) return;
    minimumScale = Math.min(0.4, nextScale);
    fitToViewport = true;
    setScale(nextScale);
    scrollHost.scrollLeft = 0;
    scrollHost.scrollTop = 0;
  }

  function handleWindowWheel(event: WheelEvent): void {
    // ブラウザのページ拡大と canvas 拡大が競合しないよう、canvas 内の modifier wheel だけを捕捉する。
    if (!isEventInsideScrollHost(event) || !isBrowserZoomWheelEvent(event))
      return;
    if (isCanvasZoomWheelEvent(event)) {
      handleWheel(event);
    } else {
      event.preventDefault();
    }
    event.stopPropagation();
  }

  function handleWheel(event: WheelEvent): void {
    // meta wheel を canvas zoom として扱い、delta 方向を UI 上の拡大縮小感に合わせて反転する。
    if (!isCanvasZoomWheelEvent(event) || Math.abs(event.deltaY) < 2) return;
    event.preventDefault();
    let direction = event.deltaY > 0 ? 1 : -1;
    direction = -direction;
    const scaleBy = 1.05;
    setScaleAtClientPoint(
      direction > 0 ? scale * scaleBy : scale / scaleBy,
      event.clientX,
      event.clientY,
    );
  }

  function preventBrowserGesture(event: Event): void {
    // trackpad gesture がブラウザ拡大として処理されないよう、canvas 内だけ既定動作を止める。
    if (!isEventInsideScrollHost(event)) return;
    event.preventDefault();
    event.stopPropagation();
  }

  function isBrowserZoomWheelEvent(event: WheelEvent): boolean {
    return event.ctrlKey || event.metaKey;
  }

  function isCanvasZoomWheelEvent(event: WheelEvent): boolean {
    return event.metaKey;
  }

  function isEventInsideScrollHost(event: Event): boolean {
    return event.target instanceof Node && scrollHost?.contains(event.target);
  }

  function resizeStage(): void {
    // scale 変更後の Konva stage、host size、周辺 margin を同時に更新して描画位置を揃える。
    stage?.size({
      width: imageSize.width * scale,
      height: imageSize.height * scale,
    });
    stage?.scale({ x: scale, y: scale });
    host.style.width = `${imageSize.width * scale}px`;
    host.style.height = `${imageSize.height * scale}px`;
    host.style.margin = `${verticalMargin()}px ${horizontalMargin()}px`;
    stage?.batchDraw();
  }

  function horizontalMargin(): number {
    return Math.max(
      fitToViewport ? fitViewportMargin : imageSize.width * scale * panMarginRatio,
      (scrollHost.clientWidth - imageSize.width * scale) / 2,
    );
  }

  function verticalMargin(): number {
    return Math.max(
      fitToViewport ? fitViewportMargin : imageSize.height * scale * panMarginRatio,
      (scrollHost.clientHeight - imageSize.height * scale) / 2,
    );
  }

  function handleDomClick(event: MouseEvent): void {
    // Konvaのclickはmouseup中に発生するため、後続のDOM clickでメニューが閉じないようここで処理する。
    if (event.button === 0 && event.ctrlKey && handleDomContextMenu(event))
      event.stopPropagation();
  }

  function handleDomContextMenu(event: MouseEvent): boolean {
    // DOM の右クリック位置を Konva pointer に同期し、hit した box のカテゴリ menu を開く。
    event.preventDefault();
    stage?.setPointersPositions(event);
    const pointer = stage?.getPointerPosition();
    if (pointer === undefined || pointer === null || stage === null) return false;
    const hitNode = stage.getIntersection(pointer);
    const hitBoxId = retrieveBoxIdByNode(hitNode);
    if (hitBoxId === null) return false;
    selectBoxForContextMenu(hitBoxId, event.shiftKey && !event.ctrlKey);
    openContextMenu(
      event.clientX,
      event.clientY,
      event.ctrlKey && event.shiftKey ? "categories" : event.shiftKey ? "alias" : "category",
    );
    return true;
  }

  function handleDomDoubleClick(event: MouseEvent): void {
    // 空白部分の double click だけを新規 box 作成に使い、既存 box 上の double click は選択操作に任せる。
    if (!editable || editorMode !== "region" || stage === null) return;
    stage.setPointersPositions(event);
    const pointer = stage.getPointerPosition();
    if (pointer === null) return;
    const hitNode = stage.getIntersection(pointer);
    if (retrieveBoxIdByNode(hitNode) !== null) return;
    createBoxAtPointer();
  }

  function handleDomPointerDown(event: PointerEvent): void {
    // 一部ブラウザでは dblclick が Konva stage に届かないため、DOM の detail=2 でも同じ作成処理を走らせる。
    if (
      event.detail !== 2 ||
      !editable ||
      editorMode !== "region" ||
      stage === null
    )
      return;
    stage.setPointersPositions(event);
    const pointer = stage.getPointerPosition();
    if (pointer === null) return;
    const hitNode = stage.getIntersection(pointer);
    if (retrieveBoxIdByNode(hitNode) !== null) return;
    createBoxAtPointer();
  }

  function retrieveBoxIdByNode(node: Konva.Node | null): string | null {
    // Konva の hit node からアプリ側の box id を逆引きし、登録外 node は対象外にする。
    if (node === null) return null;
    for (const [boxId, boxNode] of boxNodes) if (boxNode === node) return boxId;
    return null;
  }

  function showHoverCard(boxId: string, x: number, y: number): void {
    hoveredBox = { boxId, x, y };
  }

  function hideHoverCard(boxId: string): void {
    if (hoveredBox?.boxId === boxId) hoveredBox = null;
  }

  function categoryNames(box: AnnotationBox): string {
    // カテゴリIDを表示名へ変換し、未登録のIDはそのまま表示する。
    const names = box.categoryIds.map(
      (categoryId: string) =>
        categories.find(
          (category: AnnotationCategory) => category.id === categoryId,
        )?.name ?? categoryId,
    );
    return names.join(", ") || messages.uncategorized;
  }

  function firstBoxCategory(
    box: AnnotationBox,
  ): AnnotationCategory | undefined {
    return categories.find(
      (category: AnnotationCategory) => category.id === box.categoryIds[0],
    );
  }

  function boxListBackground(box: AnnotationBox): string {
    const category = firstBoxCategory(box);
    return colorWithAlpha(
      category?.colorMain ?? "#64748b",
      0.12,
    );
  }

  function boxPreviewCropStyle(box: AnnotationBox): string {
    // box 内だけを小さな preview 枠に収めるため、背景画像の scale と offset を inline style にする。
    const [x1, y1, x2, y2] = box.xyxyNormalized;
    const boxWidth = Math.max(0.001, (x2 - x1) * imageSize.width);
    const boxHeight = Math.max(0.001, (y2 - y1) * imageSize.height);
    const previewScale = Math.min(
      boxPreviewWidth / boxWidth,
      boxPreviewHeight / boxHeight,
    );
    const cropWidth = boxWidth * previewScale;
    const cropHeight = boxHeight * previewScale;
    const backgroundWidth = imageSize.width * previewScale;
    const backgroundHeight = imageSize.height * previewScale;
    const positionX = -x1 * imageSize.width * previewScale;
    const positionY = -y1 * imageSize.height * previewScale;
    return `width: ${cropWidth}px; height: ${cropHeight}px; background-image: url(${JSON.stringify(document.imageUrl)}); background-size: ${backgroundWidth}px ${backgroundHeight}px; background-position: ${positionX}px ${positionY}px;`;
  }

  function categoryCountBackground(item: { color: string }): string {
    return colorWithAlpha(item.color, 0.12);
  }

  function normalizeGraphTypeSelection(
    typeIds: string[],
    typeOptions: Array<AnnotationRelationType | AnnotationGroupType>,
  ): string[] {
    const selectedTypeIds = new Set(
      typeIds
        .map((typeId: string): string => typeId.trim())
        .filter((typeId: string): boolean => typeId !== ""),
    );
    return typeOptions
      .filter((type) => selectedTypeIds.has(type.id))
      .map((type) => type.id);
  }

  function graphTypeKey(typeIds: string[]): string {
    return typeIds.join("|");
  }

  function graphTypeDisplayName(
    typeIds: string[],
    typeOptions: Array<AnnotationRelationType | AnnotationGroupType>,
  ): string {
    if (typeIds.length === 0) return "未分類";
    return typeIds
      .map(
        (typeId: string): string =>
          typeOptions.find((type) => type.id === typeId)?.name ?? typeId,
      )
      .join(" + ");
  }

  function graphElementColor(
    typeIds: string[],
    typeOptions: Array<AnnotationRelationType | AnnotationGroupType>,
    compositeColors: GraphTypeCompositeColor[],
    colorDefaults: GraphTypeColorDefaults,
  ): string {
    if (typeIds.length === 0) return colorDefaults.untypedColorMain;
    if (typeIds.length === 1) {
      return (
        typeOptions.find((type) => type.id === typeIds[0])?.colorMain ??
        colorDefaults.untypedColorMain
      );
    }
    const key = graphTypeKey(typeIds);
    return (
      compositeColors.find(
        (color: GraphTypeCompositeColor) => graphTypeKey(color.typeIds) === key,
      )?.colorMain ?? colorDefaults.unmatchedCompositeColorMain
    );
  }

  function toggleCategoryVisibility(key: string): void {
    const selected =
      selectedCategoryKeys ?? categoryCountSummary.map((item) => item.key);
    setVisibleCategories(
      selected.includes(key)
        ? selected.filter((id) => id !== key)
        : [...selected, key],
    );
  }

  function setVisibleCategories(keys: string[] | null): void {
    displaySettings.selectedCategoryKeys = keys;
    clearSelection();
    contextMenu = null;
    hoveredBox = null;
    hoveredGraphElement = null;
  }

  function isCategoryVisible(key: string): boolean {
    return selectedCategoryKeys === null || selectedCategoryKeys.includes(key);
  }

  function boxSizeText(box: AnnotationBox): string {
    // side panel の詳細表示用に、幅、高さ、面積を正規化座標から percent 表記へ変換する。
    const [x1, y1, x2, y2] = box.xyxyNormalized;
    const width = Math.max(0, x2 - x1) * 100;
    const height = Math.max(0, y2 - y1) * 100;
    const area = boxArea(box) * 100;
    return `${messages.width}: ${formatPercent(width)} / ${messages.height}: ${formatPercent(height)} / ${messages.area}: ${formatPercent(area)}`;
  }

  function formatPercent(value: number): string {
    return `${value.toFixed(2)}%`;
  }

  function boxPosition(box: AnnotationBox): string {
    const [x1, y1, x2, y2] = box.xyxyNormalized;
    return `${formatNormalized(x1)}, ${formatNormalized(y1)} - ${formatNormalized(x2)}, ${formatNormalized(y2)}`;
  }

  function formatNormalized(value: number): string {
    return value.toFixed(3);
  }

  function openContextMenu(
    x: number,
    y: number,
    mode: CategoryMenuMode,
  ): void {
    if (!editable || selectedBoxIds.length === 0) return;
    // 長いmenuも全体をviewport内へ収め、内部scrollで末尾まで操作できる位置にする。
    const availableWidth = Math.max(
      0,
      window.innerWidth - contextMenuViewportMargin * 2,
    );
    const availableHeight = Math.max(
      0,
      window.innerHeight - contextMenuViewportMargin * 2,
    );
    const menuWidth = Math.min(contextMenuWidth, availableWidth);
    const menuHeight = Math.min(contextMenuMaxHeight, availableHeight);
    contextMenu = {
      x: Math.min(
        Math.max(contextMenuViewportMargin, x),
        Math.max(
          contextMenuViewportMargin,
          window.innerWidth - menuWidth - contextMenuViewportMargin,
        ),
      ),
      y: Math.min(
        Math.max(contextMenuViewportMargin, y),
        Math.max(
          contextMenuViewportMargin,
          window.innerHeight - menuHeight - contextMenuViewportMargin,
        ),
      ),
      mode,
      boxIds: [...selectedBoxIds],
    };
    if (mode === "categories") {
      void tick().then(() => contextMenuElement?.querySelector<HTMLButtonElement>("button")?.focus());
    }
  }

  function closeContextMenu(event: MouseEvent): void {
    if (event.target instanceof Node && contextMenuElement?.contains(event.target)) return;
    contextMenu = null;
  }

  function replaceSelectedEdgeEndpoint(
    endpoint: "source" | "target",
    node: AnnotationGraphNode,
  ): void {
    // 選択 edge の source/target だけを差し替え、自己参照や重複 edge になる変更は捨てる。
    if (!graphEditable || selectedEdgeId === null) return;
    const edge = edges.find(
      (item: AnnotationGraphEdge) => item.edgeId === selectedEdgeId,
    );
    if (edge === undefined) return;
    const nextEdge: AnnotationGraphEdge =
      endpoint === "source"
        ? { ...edge, source: node }
        : { ...edge, target: node };
    if (nodeKey(nextEdge.source) === nodeKey(nextEdge.target)) return;
    const duplicate = edges.some(
      (item: AnnotationGraphEdge) =>
        item.edgeId !== selectedEdgeId &&
        graphTypeKey(item.relationTypeIds) ===
          graphTypeKey(nextEdge.relationTypeIds) &&
        nodeKey(item.source) === nodeKey(nextEdge.source) &&
        nodeKey(item.target) === nodeKey(nextEdge.target),
    );
    if (duplicate) return;
    edges = edges.map((item: AnnotationGraphEdge) =>
      item.edgeId === selectedEdgeId ? nextEdge : item,
    );
    selectedEdgeId = nextEdge.edgeId;
    selectedBoxCandidates = [nextEdge.source, nextEdge.target]
      .filter(
        (item): item is { nodeType: "box"; boxId: string } =>
          item.nodeType === "box",
      )
      .map((item) => item.boxId);
    selectedMemberGroupIds = [nextEdge.source, nextEdge.target]
      .filter(
        (item): item is { nodeType: "group"; groupId: string } =>
          item.nodeType === "group",
      )
      .map((item) => item.groupId);
    sourceNode = null;
    edgeEndpointEditMode = null;
    if (editable) markDirty();
  }

  function toggleSelectedEdgeRelationType(relationTypeId: string): void {
    // 選択 edge の relation type 集合を checkbox 操作に合わせて更新する。
    if (!graphEditable || selectedEdgeId === null) return;
    const edge = edges.find(
      (item: AnnotationGraphEdge) => item.edgeId === selectedEdgeId,
    );
    if (edge === undefined) return;
    const nextRelationTypeIds = normalizeGraphTypeSelection(
      edge.relationTypeIds.includes(relationTypeId)
        ? edge.relationTypeIds.filter(
            (typeId: string) => typeId !== relationTypeId,
          )
        : [...edge.relationTypeIds, relationTypeId],
      relationTypes,
    );
    if (
      graphTypeKey(edge.relationTypeIds) === graphTypeKey(nextRelationTypeIds)
    )
      return;
    const duplicate = edges.some(
      (item: AnnotationGraphEdge) =>
        item.edgeId !== selectedEdgeId &&
        nodeKey(item.source) === nodeKey(edge.source) &&
        nodeKey(item.target) === nodeKey(edge.target) &&
        graphTypeKey(item.relationTypeIds) ===
          graphTypeKey(nextRelationTypeIds),
    );
    if (duplicate) return;
    edges = edges.map((item: AnnotationGraphEdge) =>
      item.edgeId === selectedEdgeId
        ? { ...item, relationTypeIds: nextRelationTypeIds }
        : item,
    );
    selectedRelationTypeIds = nextRelationTypeIds;
    if (editable) markDirty();
  }

  function canRequestVlmTarget(
    target: VlmGraphTypeCandidateRequest["target"],
  ): boolean {
    return (
      editable &&
      vlmGraphTypeCandidateUrl !== null &&
      graphEditable &&
      (target.kind === "group"
        ? groupTypes.some((type: AnnotationGroupType) => type.isSelectable)
        : selectableRelationTypes.length > 0) &&
      (target.kind !== "crossPageRelation" ||
        (!dirty &&
          crossPageRelations.some(
            (relation) => relation.relationId === target.relationId,
          ))) &&
      vlmCandidateState.status !== "loading"
    );
  }

  function vlmStateTargets(
    target: VlmGraphTypeCandidateRequest["target"],
  ): boolean {
    if (vlmCandidateState.status === "idle") return false;
    if (vlmCandidateState.target.kind !== target.kind) return false;
    if (target.kind === "edge") {
      return (
        vlmCandidateState.target.kind === "edge" &&
        vlmCandidateState.target.edgeId === target.edgeId
      );
    }
    if (target.kind === "group") {
      return (
        vlmCandidateState.target.kind === "group" &&
        vlmCandidateState.target.groupId === target.groupId
      );
    }
    return (
      vlmCandidateState.target.kind === "crossPageRelation" &&
      vlmCandidateState.target.relationId === target.relationId
    );
  }

  async function requestVlmGraphTypeCandidate(
    requestedTarget: VlmGraphTypeCandidateRequest["target"] | null = null,
  ): Promise<void> {
    const target = requestedTarget ?? selectedVlmTarget;
    if (
      target === null ||
      !canRequestVlmTarget(target) ||
      vlmGraphTypeCandidateUrl === null ||
      (target.kind === "crossPageRelation" && dirty)
    )
      return;
    const requestSequence = ++vlmRequestSequence;
    vlmCandidateState = { status: "loading", target };
    try {
      const requestBody: VlmGraphTypeCandidateRequest =
        target.kind === "crossPageRelation"
          ? { target, stateVersion: currentStateVersion }
          : {
              target,
              imageWidth: imageSize.width,
              imageHeight: imageSize.height,
              boxes,
              groups,
              edges,
            };
      const response = await fetch(vlmGraphTypeCandidateUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(requestBody),
      });
      if (!response.ok) {
        let message = messages.vlmCandidateFailed;
        try {
          const reason = readErrorReason(await response.json());
          if (reason !== null) message = reason;
        } catch {
          // non-JSON error responseは利用者向けの共通メッセージに揃える。
        }
        if (requestSequence === vlmRequestSequence)
          vlmCandidateState = { status: "failed", target, message };
        return;
      }
      const body = parseVlmGraphTypeCandidateResponse(await response.json());
      if (body === null) throw new Error("Invalid VLM candidate response.");
      if (requestSequence !== vlmRequestSequence) return;
      vlmCandidateState = {
        status: "succeeded",
        target,
        candidate: body.candidate,
        promptPreview: body.promptPreview,
      };
    } catch {
      if (requestSequence === vlmRequestSequence)
        vlmCandidateState = {
          status: "failed",
          target,
          message: messages.vlmCandidateFailed,
        };
    }
  }

  function applyVlmGraphTypeCandidate(): void {
    if (!editable || vlmCandidateState.status !== "succeeded") return;
    if (vlmCandidateState.target.kind === "edge") {
      applyVlmEdgeTypeCandidate(
        vlmCandidateState.target.edgeId,
        vlmCandidateState.candidate.typeIds,
      );
      return;
    }
    if (vlmCandidateState.target.kind === "crossPageRelation") {
      applyVlmCrossPageRelationTypeCandidate(
        vlmCandidateState.target.relationId,
        vlmCandidateState.candidate.typeIds,
      );
      return;
    }
    applyVlmGroupTypeCandidate(
      vlmCandidateState.target.groupId,
      vlmCandidateState.candidate.typeIds,
    );
  }

  function resetVlmCandidateState(): void {
    vlmRequestSequence += 1;
    vlmCandidateState = { status: "idle" };
  }

  function openVlmPromptDialog(): void {
    if (vlmCandidateState.status !== "succeeded") return;
    if (!vlmPromptDialog.open) vlmPromptDialog.showModal();
  }

  function buildVlmPromptMetadataText(
    promptPreview: VlmGraphTypePromptPreview,
  ): string {
    return JSON.stringify(
      {
        target: promptPreview.target,
        typeOptions: promptPreview.typeOptions,
      },
      null,
      2,
    );
  }

  function markDirty(): void {
    resetVlmCandidateState();
    if (history !== null) {
      history = commitEditorSnapshot(history, currentEditorSnapshot());
      dirty = isEditorHistoryDirty(history);
    } else {
      dirty = true;
    }
  }

  function addCrossPageRelation(
    relation: AnnotationRelation,
    remoteNodeSummary: AnnotationRemoteNodeSummary,
  ): void {
    if (!editable || taskPageId === undefined) return;
    const duplicate = currentEditorSnapshot().relations.some(
      (existing) =>
        nodeRefKey(existing.source) === nodeRefKey(relation.source) &&
        nodeRefKey(existing.target) === nodeRefKey(relation.target) &&
        graphTypeKey(existing.relationTypeIds) === graphTypeKey(relation.relationTypeIds),
    );
    if (duplicate) return;
    upsertRemoteNodeSummary(remoteNodeSummary);
    restoreEditorSnapshot(addEditorRelation(currentEditorSnapshot(), relation));
    sourceNode = null;
    markDirty();
  }

  function deleteCrossPageRelation(relationId: string): void {
    if (!editable) return;
    restoreEditorSnapshot(removeEditorRelation(currentEditorSnapshot(), relationId));
    markDirty();
  }

  function replaceCrossPageRelation(
    relation: AnnotationRelation,
    remoteNodeSummary: AnnotationRemoteNodeSummary,
  ): void {
    if (!editable) return;
    const snapshot = currentEditorSnapshot();
    const duplicate = snapshot.relations.some((existing) => existing.relationId !== relation.relationId
      && nodeRefKey(existing.source) === nodeRefKey(relation.source)
      && nodeRefKey(existing.target) === nodeRefKey(relation.target)
      && graphTypeKey(existing.relationTypeIds) === graphTypeKey(relation.relationTypeIds));
    if (duplicate) return;
    upsertRemoteNodeSummary(remoteNodeSummary);
    restoreEditorSnapshot({ ...snapshot, relations: snapshot.relations.map((existing) => existing.relationId === relation.relationId ? structuredClone(relation) : existing) });
    markDirty();
  }

  function localNodeForCrossPageRelation(
    relation: AnnotationRelation,
  ): AnnotationNodeRef | null {
    return (
      [relation.source, relation.target].find(
        (node) => node.taskPageId === taskPageId,
      ) ?? null
    );
  }

  function nodeRefKey(node: AnnotationNodeRef): string {
    return `${node.taskPageId}:${node.nodeType}:${node.nodeId}`;
  }

  function crossPageRelationLabel(relation: AnnotationRelation): string {
    return `${qualifiedNodeLabel(relation.source)} → ${qualifiedNodeLabel(relation.target)}`;
  }

  function qualifiedNodeLabel(node: AnnotationNodeRef): string {
    if (node.taskPageId === taskPageId) return `${node.nodeType}:${node.nodeId}`;
    const summary = currentRemoteNodeSummaries.find((item) => nodeRefKey(item.node) === nodeRefKey(node));
    const page = taskPages.find((item) => item.id === node.taskPageId);
    return `P${summary?.taskPageOrder ?? page?.taskPageOrder ?? "?"} ${node.nodeType}:${summary?.label ?? node.nodeId}`;
  }

  function upsertRemoteNodeSummary(summary: AnnotationRemoteNodeSummary): void {
    draftRemoteNodeSummaries = [
      ...draftRemoteNodeSummaries.filter(
        (item) => nodeRefKey(item.node) !== nodeRefKey(summary.node),
      ),
      summary,
    ];
  }

  function relationNodePreview(node: AnnotationNodeRef): AnnotationNodePreview | null {
    if (node.taskPageId !== taskPageId) {
      return (
        currentRemoteNodeSummaries.find(
          (item) => nodeRefKey(item.node) === nodeRefKey(node),
        )?.preview ?? null
      );
    }
    const box =
      node.nodeType === "box"
        ? boxes.find((item) => item.boxId === node.nodeId)
        : undefined;
    const groupBounds =
      node.nodeType === "group"
        ? localGroupPreviewBounds.get(node.nodeId)
        : undefined;
    const xyxyNormalized =
      box?.xyxyNormalized ??
      (groupBounds === undefined
        ? null
        : ([
            groupBounds.x,
            groupBounds.y,
            groupBounds.x + groupBounds.width,
            groupBounds.y + groupBounds.height,
          ] satisfies AnnotationBox["xyxyNormalized"]));
    return xyxyNormalized === null
      ? null
      : {
          imageUrl: document.imageUrl,
          imageWidth: document.imageWidth,
          imageHeight: document.imageHeight,
          xyxyNormalized,
        };
  }

  function applyVlmEdgeTypeCandidate(
    edgeId: string,
    candidateTypeIds: string[],
  ): void {
    const edge = edges.find(
      (item: AnnotationGraphEdge) => item.edgeId === edgeId,
    );
    if (edge === undefined) return;
    const nextRelationTypeIds = normalizeGraphTypeSelection(
      candidateTypeIds,
      relationTypes,
    );
    if (
      graphTypeKey(edge.relationTypeIds) === graphTypeKey(nextRelationTypeIds)
    )
      return;
    const duplicate = edges.some(
      (item: AnnotationGraphEdge) =>
        item.edgeId !== edgeId &&
        nodeKey(item.source) === nodeKey(edge.source) &&
        nodeKey(item.target) === nodeKey(edge.target) &&
        graphTypeKey(item.relationTypeIds) ===
          graphTypeKey(nextRelationTypeIds),
    );
    if (duplicate) return;
    edges = edges.map((item: AnnotationGraphEdge) =>
      item.edgeId === edgeId
        ? { ...item, relationTypeIds: nextRelationTypeIds }
        : item,
    );
    selectedRelationTypeIds = nextRelationTypeIds;
    markDirty();
  }

  function applyVlmCrossPageRelationTypeCandidate(
    relationId: string,
    candidateTypeIds: string[],
  ): void {
    const snapshot = currentEditorSnapshot();
    const relation = snapshot.relations.find(
      (item) => item.relationId === relationId,
    );
    if (relation === undefined) return;
    const nextRelationTypeIds = normalizeGraphTypeSelection(
      candidateTypeIds,
      relationTypes,
    );
    if (
      graphTypeKey(relation.relationTypeIds) ===
      graphTypeKey(nextRelationTypeIds)
    )
      return;
    const duplicate = snapshot.relations.some(
      (item) =>
        item.relationId !== relationId &&
        nodeRefKey(item.source) === nodeRefKey(relation.source) &&
        nodeRefKey(item.target) === nodeRefKey(relation.target) &&
        graphTypeKey(item.relationTypeIds) ===
          graphTypeKey(nextRelationTypeIds),
    );
    if (duplicate) return;
    restoreEditorSnapshot({
      ...snapshot,
      relations: snapshot.relations.map((item) =>
        item.relationId === relationId
          ? { ...item, relationTypeIds: nextRelationTypeIds }
          : item,
      ),
    });
    markDirty();
  }

  function applyVlmGroupTypeCandidate(
    groupId: string,
    candidateTypeIds: string[],
  ): void {
    const group = groups.find(
      (item: AnnotationGraphGroup) => item.groupId === groupId,
    );
    if (group === undefined) return;
    const nextGroupTypeIds = normalizeGraphTypeSelection(
      candidateTypeIds,
      groupTypes,
    );
    if (graphTypeKey(group.groupTypeIds) === graphTypeKey(nextGroupTypeIds))
      return;
    groups = groups.map((item: AnnotationGraphGroup) =>
      item.groupId === groupId
        ? { ...item, groupTypeIds: nextGroupTypeIds }
        : item,
    );
    selectedGroupTypeIds = nextGroupTypeIds;
    markDirty();
  }

  function toggleSelectedGroupType(groupTypeId: string): void {
    // 選択 group の type 集合を checkbox 操作に合わせて更新する。
    if (!editable || selectedGroupId === null) return;
    const group = groups.find(
      (item: AnnotationGraphGroup) => item.groupId === selectedGroupId,
    );
    if (group === undefined) return;
    const nextGroupTypeIds = normalizeGraphTypeSelection(
      group.groupTypeIds.includes(groupTypeId)
        ? group.groupTypeIds.filter((typeId: string) => typeId !== groupTypeId)
        : [...group.groupTypeIds, groupTypeId],
      groupTypes,
    );
    if (graphTypeKey(group.groupTypeIds) === graphTypeKey(nextGroupTypeIds))
      return;
    groups = groups.map((item: AnnotationGraphGroup) =>
      item.groupId === selectedGroupId
        ? { ...item, groupTypeIds: nextGroupTypeIds }
        : item,
    );
    selectedGroupTypeIds = nextGroupTypeIds;
    markDirty();
  }

  function createGroupFromSelection(): void {
    // 選択中の box/group 候補から、type なしの member list を作る。
    if (!editable || !canCreateSelectedGroup) return;
    const selectedGroupMemberIds = selectedExistingMemberGroupIds;
    const members = [
      ...selectedBoxIds.map((boxId: string) => ({
        memberId: crypto.randomUUID(),
        memberType: "box" as const,
        memberBoxId: boxId,
        memberOrder: 0,
      })),
      ...selectedGroupMemberIds.map((groupId: string) => ({
        memberId: crypto.randomUUID(),
        memberType: "group" as const,
        memberGroupId: groupId,
        memberOrder: 0,
      })),
    ].map((member, index) => ({ ...member, memberOrder: index }));
    const group: AnnotationGraphGroup = {
      groupId: crypto.randomUUID(),
      groupTypeIds: [],
      members,
    };
    groups = [...groups, group];
    selectedGroupId = group.groupId;
    selectedMemberGroupIds = [];
    selectedGroupTypeIds = [];
    markDirty();
  }

  function addSelectionToSelectedGroup(): void {
    // 選択済み group に、現在選択中の box と member group 候補を末尾順で追加する。
    if (!editable || selectedGroupId === null) return;
    const targetGroupId = selectedGroupId;
    const targetGroup = groups.find(
      (group: AnnotationGraphGroup) => group.groupId === targetGroupId,
    );
    if (targetGroup === undefined) return;
    const currentKeys = new Set(
      targetGroup.members.map((member) =>
        member.memberType === "box"
          ? `box:${member.memberBoxId}`
          : `group:${member.memberGroupId}`,
      ),
    );
    const candidates = [
      ...selectedBoxIds.map((boxId: string) => ({
        memberId: crypto.randomUUID(),
        memberType: "box" as const,
        memberBoxId: boxId,
        memberOrder: 0,
      })),
      ...selectedMemberGroupIds
        .filter(
          (groupId: string) =>
            groupId !== targetGroupId &&
            canAddGroupMember(targetGroupId, groupId),
        )
        .map((groupId: string) => ({
          memberId: crypto.randomUUID(),
          memberType: "group" as const,
          memberGroupId: groupId,
          memberOrder: 0,
        })),
    ].filter(
      (member) =>
        !currentKeys.has(
          member.memberType === "box"
            ? `box:${member.memberBoxId}`
            : `group:${member.memberGroupId}`,
        ),
    );
    if (candidates.length === 0) return;
    const nextMembers = [...targetGroup.members, ...candidates].map(
      (member, index) => ({ ...member, memberOrder: index }),
    );
    updateGroupMembers(targetGroupId, nextMembers);
    selectedBoxCandidates = [];
    selectedMemberGroupIds = [];
  }

  function removeGroupMember(groupId: string, memberId: string): void {
    // member id を指定して選択 group から外し、member order を詰め直して表示と保存を安定させる。
    const group = groups.find(
      (item: AnnotationGraphGroup) => item.groupId === groupId,
    );
    if (group === undefined) return;
    const nextMembers = group.members
      .filter((member) => member.memberId !== memberId)
      .map((member, index) => ({ ...member, memberOrder: index }));
    if (nextMembers.length === 0) {
      selectedGroupId = groupId;
      deleteSelectedGraphElement();
      return;
    }
    updateGroupMembers(groupId, nextMembers);
  }

  function moveGroupMember(
    groupId: string,
    memberId: string,
    direction: -1 | 1,
  ): void {
    // group member を上下へ移動し、配列順と memberOrder を同じ順序に再採番する。
    const group = groups.find(
      (item: AnnotationGraphGroup) => item.groupId === groupId,
    );
    if (group === undefined) return;
    const index = group.members.findIndex(
      (member) => member.memberId === memberId,
    );
    const targetIndex = index + direction;
    if (index < 0 || targetIndex < 0 || targetIndex >= group.members.length)
      return;
    const nextMembers = [...group.members];
    const [member] = nextMembers.splice(index, 1);
    if (member === undefined) return;
    nextMembers.splice(targetIndex, 0, member);
    updateGroupMembers(
      groupId,
      nextMembers.map((item, memberIndex) => ({
        ...item,
        memberOrder: memberIndex,
      })),
    );
  }

  function updateGroupMembers(
    groupId: string,
    nextMembers: AnnotationGraphGroup["members"],
  ): void {
    // 選択 group の members を置き換え、変更後も同じ group を選択したまま dirty にする。
    const beforeGroup = groups.find((group) => group.groupId === groupId);
    if (beforeGroup === undefined) return;
    groups = groups
      .map((group: AnnotationGraphGroup) =>
        group.groupId === groupId ? { ...group, members: nextMembers } : group,
      )
      .filter((group: AnnotationGraphGroup) => group.members.length > 0);
    markDirty();
  }

  function toggleMemberGroup(groupId: string): void {
    selectedMemberGroupIds = selectedMemberGroupIds.includes(groupId)
      ? selectedMemberGroupIds.filter((id: string) => id !== groupId)
      : [...selectedMemberGroupIds, groupId];
  }

  function canAddGroupMember(
    targetGroupId: string,
    memberGroupId: string,
  ): boolean {
    return canAddGroupMemberToGroups(groups, targetGroupId, memberGroupId);
  }

  function deleteSelectedGraphElement(): void {
    // graph mode の選択 edge/group を削除する。group 削除では参照 edge と親 group member も整理する。
    if (selectedEdgeId !== null) {
      edges = edges.filter(
        (edge: AnnotationGraphEdge) => edge.edgeId !== selectedEdgeId,
      );
      selectedEdgeId = null;
      edgeEndpointEditMode = null;
      if (editable) markDirty();
      return;
    }
    if (selectedGroupId === null) return;
    const deletedGroupId = selectedGroupId;
    const currentSnapshot = currentEditorSnapshot();
    const nextSnapshot = removeEditorGroups(currentSnapshot, taskPageId ?? "", new Set([deletedGroupId]));
    const remainingGroupIds = new Set(nextSnapshot.groups.map((group) => group.groupId));
    const remainingRelationIds = new Set(nextSnapshot.relations.map((relation) => relation.relationId));
    const deletedRelations = currentSnapshot.relations.filter((relation) => !remainingRelationIds.has(relation.relationId));
    const deletedCrossRelations = deletedRelations.filter((relation) => relation.source.taskPageId !== relation.target.taskPageId);
    if (deletedRelations.length > 0 || currentSnapshot.groups.filter((group) => !remainingGroupIds.has(group.groupId)).length > 1) {
      const remotePageIds = new Set(deletedCrossRelations.flatMap((relation) => [relation.source.taskPageId, relation.target.taskPageId]).filter((pageId) => pageId !== taskPageId));
      const remotePages = [...remotePageIds].map((pageId) => {
        const page = taskPages.find((candidate) => candidate.id === pageId);
        return page === undefined ? pageId : `P${page.taskPageOrder} ${page.fileName}`;
      });
      const confirmation = messages.graphDeleteGroupReferencesConfirm
        .replace("{groupCount}", String(currentSnapshot.groups.filter((group) => !remainingGroupIds.has(group.groupId)).length))
        .replace("{relationCount}", String(deletedRelations.length))
        .replace("{crossRelationCount}", String(deletedCrossRelations.length))
        .replace("{pages}", remotePages.length === 0 ? "-" : remotePages.join(", "));
      if (!window.confirm(confirmation)) return;
    }
    restoreEditorSnapshot(nextSnapshot);
    selectedGroupId = null;
    if (editable) markDirty();
  }

  function relationReferencesCurrentNodes(
    relation: AnnotationRelation,
    boxIds: ReadonlySet<string>,
    groupIds: ReadonlySet<string>,
  ): boolean {
    return [relation.source, relation.target].some(
      (node) =>
        node.taskPageId === taskPageId &&
        ((node.nodeType === "box" && boxIds.has(node.nodeId)) ||
          (node.nodeType === "group" && groupIds.has(node.nodeId))),
    );
  }

  function isSourceBoxId(boxId: string): boolean {
    return sourceNode?.nodeType === "box" && sourceNode.boxId === boxId;
  }

  function isSourceGroupId(groupId: string): boolean {
    return sourceNode?.nodeType === "group" && sourceNode.groupId === groupId;
  }

  function setGraphPanelTab(nextTab: "relations" | "groups"): void {
    // relation/group tab の切り替え時に、別 tab の一時選択や endpoint 編集状態を片付ける。
    if (graphPanelTab === nextTab) return;
    graphPanelTab = nextTab;
    sourceNode = null;
    selectedEdgeId = null;
    edgeEndpointEditMode = null;
    resetVlmCandidateState();
  }

  function handleGraphTabKeydown(event: KeyboardEvent): void {
    // WAI-ARIA tabs patternに合わせ、左右/Home/Endで選択とfocusを同時に移す。
    let nextTab: "relations" | "groups" | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      nextTab = graphPanelTab === "relations" ? "groups" : "relations";
    } else if (event.key === "Home") {
      nextTab = "relations";
    } else if (event.key === "End") {
      nextTab = "groups";
    }
    if (nextTab === null) return;
    event.preventDefault();
    setGraphPanelTab(nextTab);
    window.document.getElementById(`graph-tab-${nextTab}`)?.focus();
  }

  function nodeLabel(node: AnnotationGraphNode): string {
    // graph node の表示名を box/group の現在状態から作り、見つからない場合は id を fallback にする。
    if (node.nodeType === "box") return node.boxId;
    const group = groups.find(
      (item: AnnotationGraphGroup) => item.groupId === node.groupId,
    );
    return group === undefined
      ? node.groupId
      : graphTypeDisplayName(group.groupTypeIds, groupTypes);
  }

  function vlmCandidateTypeName(candidate: VlmGraphTypeJudgeResult): string {
    const typeOptions =
      vlmCandidateState.status === "succeeded" &&
      vlmCandidateState.target.kind === "group"
        ? groupTypes
        : relationTypes;
    const name = graphTypeDisplayName(candidate.typeIds, typeOptions);
    return candidate.typeIds.length > 0 ? name : (candidate.typeName ?? name);
  }

  function clearSelection(): void {
    // Escape などで box、group、edge、source、context menu の選択状態をまとめて初期化する。
    selectedBoxCandidates = [];
    selectedGroupId = null;
    selectedMemberGroupIds = [];
    selectedEdgeId = null;
    sourceNode = null;
    edgeEndpointEditMode = null;
    resetVlmCandidateState();
  }

  function showGraphHover(
    kind: "edge" | "group",
    id: string,
    x: number,
    y: number,
  ): void {
    hoveredGraphElement = { kind, id, x, y };
  }

  function hideGraphHover(kind: "edge" | "group", id: string): void {
    if (hoveredGraphElement?.kind === kind && hoveredGraphElement.id === id)
      hoveredGraphElement = null;
  }

  function groupDisplayName(group: AnnotationGraphGroup): string {
    return graphTypeDisplayName(group.groupTypeIds, groupTypes);
  }

  function memberLabel(
    member: AnnotationGraphGroup["members"][number],
  ): string {
    // group member の表示名を member type ごとに組み立て、欠落した参照も id で追跡できるようにする。
    if (member.memberType === "box") return member.memberBoxId;
    const group = groups.find(
      (item: AnnotationGraphGroup) => item.groupId === member.memberGroupId,
    );
    return group === undefined ? member.memberGroupId : groupDisplayName(group);
  }

  function openMarkdownLink(href: string): void {
    window.location.assign(
      href.startsWith("/") ? `${resolve("/")}${href.slice(1)}` : href,
    );
  }
</script>

<div class="editor-shell">
  <div class="canvas-row" class:sidebar-closed={!displaySettings.sidebarOpen}>
    <div class="scroll-host" {@attach attachScrollHost}>
      <div
        class="stage-host"
        {@attach attachStageHost}
        role="img"
        aria-label={`${document.documentFolder}/${document.pageFileName}`}
        aria-busy={!canvasReady}
        data-task-id={taskId}
        data-task-page-id={taskPageId}
        data-cross-page-relation-badge-count={visibleCrossPageRelationBadgeCount}
      ></div>
      {#if hoveredBox !== null && hoveredBoxRecord !== null}
        <div
          class="hover-card"
          role="status"
          style:left={`${hoveredBox.x + 12}px`}
          style:top={`${hoveredBox.y + 12}px`}
        >
          <strong>{categoryNames(hoveredBoxRecord)}</strong>
          {#if hoveredBoxRecord.text !== null && hoveredBoxRecord.text.trim() !== ""}
            <span class="hover-card-text">{messages.text}: {hoveredBoxRecord.text}</span>
          {/if}
          {#if hoveredBoxCrossPageRelationCount > 0}
            <span
              >{messages.crossPageRelations}:
              {hoveredBoxCrossPageRelationCount}</span
            >
          {/if}
        </div>
      {/if}
      {#if graphHoverLabel !== null}
        <div
          class="hover-card"
          role="status"
          style:left={`${graphHoverLabel.x + 12}px`}
          style:top={`${graphHoverLabel.y + 12}px`}
        >
          <strong>{graphHoverLabel.text}</strong>
          {#if graphHoverLabel.crossPageRelationCount > 0}
            <span
              >{messages.crossPageRelations}:
              {graphHoverLabel.crossPageRelationCount}</span
            >
          {/if}
        </div>
      {/if}
      {#if contextMenu !== null}
        <div
          class="context-menu"
          bind:this={contextMenuElement}
          role={contextMenu.mode === "categories" ? "group" : "menu"}
          aria-label={messages.category}
          style:left={`${contextMenu.x}px`}
          style:top={`${contextMenu.y}px`}
        >
          {#if contextMenu.mode !== "alias"}
            {#each categories.filter((category: AnnotationCategory) => category.isSelectable) as category (category.id)}
              {@const selection = boxCategorySelectionState(contextMenuBoxes, category.id)}
              <button
                type="button"
                class="category-option"
                style:--option-color={category.colorMain}
                style:--option-background={colorWithAlpha(category.colorMain, 0.1)}
                aria-pressed={selection === "some" ? "mixed" : selection === "all"}
                onclick={() => contextMenu?.mode === "categories"
                  ? toggleCategory(category.id)
                  : applyCategory(category.id)}
              >
                {#if selection !== "none"}
                  <span class="category-swatch" class:mixed={selection === "some"} aria-hidden="true"></span>
                {:else}
                  <span aria-hidden="true"></span>
                {/if}
                <span>{category.name}</span>
              </button>
            {/each}
          {:else}
            {#each aliases.filter((alias: AnnotationCategoryAlias) => alias.isSelectable) as alias (alias.id)}
              <button
                type="button"
                class="alias-option"
                aria-pressed={isAliasAppliedToSelection(alias)}
                onclick={() => applyAlias(alias.categoryIds)}
              >
                {#if isAliasAppliedToSelection(alias)}
                  <span class="alias-swatches" aria-hidden="true">
                    {#each categoriesForAlias(alias) as category (category.id)}
                      <span style:background={category.colorMain}></span>
                    {/each}
                  </span>
                {:else}
                  <span aria-hidden="true"></span>
                {/if}
                <span>{alias.name}</span>
              </button>
            {/each}
          {/if}
        </div>
      {/if}
    </div>
    <aside id={sidebarId} class="side-panel" hidden={!displaySettings.sidebarOpen}>
      {#snippet boxTextEditor()}
        {#each selectedBoxes.length === 1 ? selectedBoxes : [] as box (box.boxId)}
          <label class="field box-text-editor">
            <span>{messages.text}</span>
            <textarea
              rows="4"
              value={box.text ?? ""}
              readonly={!editable}
              oninput={(event) => updateBoxText(box.boxId, event.currentTarget.value)}
            ></textarea>
          </label>
          {#if considerationEditable}
            <BoxConsiderationEditor
              memo={Object.hasOwn(considerationDrafts, box.boxId) ? considerationDrafts[box.boxId] : considerations.find((record) => record.boxId === box.boxId)?.memo ?? null}
              consideration={considerations.find((record) => record.boxId === box.boxId) ?? null}
              {messages}
              disabled={considerationSaveStatus === "loading"}
              onChange={(memo) => updateConsiderationDraft(box.boxId, memo)}
            />
          {/if}
        {/each}
      {/snippet}
      {#if sidebarControls}
        <section class="sidebar-controls">
          {@render sidebarControls(boxTextEditor)}
        </section>
      {:else}
        {@render boxTextEditor()}
      {/if}
      <section class="mode-panel" aria-label={messages.annotationToolbar}>
        <div
          class="mode-toggle"
          role="group"
          aria-label={messages.annotationToolbar}
        >
          <button
            type="button"
            class:active={editorMode === "region"}
            onclick={() => (editorMode = "region")}
            >{messages.regionMode}</button
          >
          <button
            type="button"
            class:active={editorMode === "graph"}
            onclick={() => (editorMode = "graph")}>{messages.graphMode}</button
          >
        </div>
      </section>

      <details class="display-settings">
        <summary>{messages.annotationDisplaySettings}</summary>
        <label class="display-setting">
          <span>{messages.boxStrokeWidth}</span>
          <span class="display-setting-value" aria-hidden="true">{boxDisplayStyle.strokeWidth}px</span>
          <input type="range" min="0.5" max="8" step="0.5"
            aria-label={messages.boxStrokeWidth}
            aria-valuetext={`${boxDisplayStyle.strokeWidth}px`}
            bind:value={boxDisplayStyle.strokeWidth} />
        </label>
        <label class="display-setting">
          <span>{messages.boxFillOpacity}</span>
          <span class="display-setting-value" aria-hidden="true">{Math.round(boxDisplayStyle.fillOpacity * 100)}%</span>
          <input type="range" min="0" max="1" step="0.01"
            aria-label={messages.boxFillOpacity}
            aria-valuetext={`${Math.round(boxDisplayStyle.fillOpacity * 100)}%`}
            bind:value={boxDisplayStyle.fillOpacity} />
        </label>
      </details>

      {#if editorMode === "graph"}
        <section class="graph-panel">
          <div class="tab-row" role="tablist" aria-label={messages.graphMode}>
            <button
              id="graph-tab-relations"
              type="button"
              role="tab"
              aria-selected={graphPanelTab === "relations"}
              aria-controls="graph-panel-relations"
              tabindex={graphPanelTab === "relations" ? 0 : -1}
              class:active={graphPanelTab === "relations"}
              onclick={() => setGraphPanelTab("relations")}
              onkeydown={handleGraphTabKeydown}>{messages.relations}</button
            >
            <button
              id="graph-tab-groups"
              type="button"
              role="tab"
              aria-selected={graphPanelTab === "groups"}
              aria-controls="graph-panel-groups"
              tabindex={graphPanelTab === "groups" ? 0 : -1}
              class:active={graphPanelTab === "groups"}
              onclick={() => setGraphPanelTab("groups")}
              onkeydown={handleGraphTabKeydown}>{messages.groups}</button
            >
          </div>
          {#if relationTypeCountSummary.length > 0 || groupTypeCountSummary.length > 0}
            <section
              class="category-summary graph-summary"
              aria-label={messages.graphMode}
            >
              {#if relationTypeCountSummary.length > 0}
                <h3>{messages.relationTypes}</h3>
                <ul>
                  {#each relationTypeCountSummary as item (item.key)}
                    <li
                      style:--summary-color={item.color}
                      style:--summary-bg={categoryCountBackground(item)}
                    >
                      <span>{item.name}</span>
                      <strong>{item.count}</strong>
                    </li>
                  {/each}
                </ul>
              {/if}
              {#if groupTypeCountSummary.length > 0}
                <h3>{messages.groupTypes}</h3>
                <ul>
                  {#each groupTypeCountSummary as item (item.key)}
                    <li
                      style:--summary-color={item.color}
                      style:--summary-bg={categoryCountBackground(item)}
                    >
                      <span>{item.name}</span>
                      <strong>{item.count}</strong>
                    </li>
                  {/each}
                </ul>
              {/if}
            </section>
          {/if}
          <div
            id="graph-panel-relations"
            class="graph-tabpanel"
            role="tabpanel"
            aria-labelledby="graph-tab-relations"
            tabindex="0"
            hidden={graphPanelTab !== "relations"}
          >
            {#if sourceNode === null}
              <div class="graph-source-picker">
                <p class="graph-status">{messages.selectSourceNode}</p>
                <button
                  type="button"
                  disabled={!graphEditable || selectedSourceCandidate === null}
                  onclick={markSelectedNodeAsSource}
                  >{messages.markSourceNode}</button
                >
              </div>
            {:else}
              <div class="graph-status source-status" role="status">
                <span>{messages.sourceNode}</span>
                <strong>{nodeLabel(sourceNode)}</strong>
                <small>{messages.selectTargetNode}</small>
              </div>
            {/if}
            {#if editable && taskPageId !== undefined && targetNodesUrlTemplate !== null}
              <AnnotationRelationPicker
                currentTaskPageId={taskPageId}
                source={qualifiedSourceNode}
                stateVersion={currentStateVersion}
                {targetPageSummaries}
                {categories}
                {relationTypes}
                {targetNodesUrlTemplate}
                {messages}
                onAdd={addCrossPageRelation}
              />
            {/if}
            {#if selectedEdgeRecord !== null}
              <p class="graph-status">
                {nodeLabel(selectedEdgeRecord.source)} -> {nodeLabel(
                  selectedEdgeRecord.target,
                )}
              </p>
              {#if graphEditable}
                <fieldset class="type-checkboxes">
                  <legend>{messages.relationType}</legend>
                  {#each relationTypes.filter((type: AnnotationRelationType) => type.isSelectable) as relationType (relationType.id)}
                    <label>
                      <input
                        type="checkbox"
                        checked={selectedRelationTypeIds.includes(
                          relationType.id,
                        )}
                        onchange={() =>
                          toggleSelectedEdgeRelationType(relationType.id)}
                      />
                      <span>{relationType.name}</span>
                    </label>
                  {/each}
                </fieldset>
                {#if editable && vlmGraphTypeCandidateUrl !== null}
                  <section
                    class="vlm-panel"
                    aria-label={messages.vlmRelationSettings}
                  >
                    <div class="vlm-actions">
                      <button
                        type="button"
                        class="primary"
                        disabled={!canRequestVlmGraphTypeCandidate}
                        onclick={() => void requestVlmGraphTypeCandidate()}
                        >{messages.vlmGetCandidate}</button
                      >
                    </div>
                    {#if vlmCandidateState.status === "loading" && vlmStateTargets({ kind: "edge", edgeId: selectedEdgeRecord.edgeId })}
                      <p class="graph-status" role="status" aria-live="polite">
                        {messages.vlmGetCandidate}
                      </p>
                    {:else if vlmCandidateState.status === "failed" && vlmStateTargets({ kind: "edge", edgeId: selectedEdgeRecord.edgeId })}
                      <p
                        class="graph-status vlm-error"
                        role="status"
                        aria-live="polite"
                      >
                        {vlmCandidateState.message}
                      </p>
                    {:else if vlmCandidateState.status === "succeeded" && vlmCandidateState.target.kind === "edge" && vlmCandidateState.target.edgeId === selectedEdgeRecord.edgeId}
                      <section
                        class="vlm-result"
                        role="status"
                        aria-live="polite"
                      >
                        <strong
                          >{vlmCandidateTypeName(
                            vlmCandidateState.candidate,
                          )}</strong
                        >
                        <small
                          >{Math.round(
                            vlmCandidateState.candidate.confidence * 100,
                          )}%</small
                        >
                        {#if vlmCandidateState.candidate.reason !== ""}
                          <p class="vlm-reason">
                            {vlmCandidateState.candidate.reason}
                            <button
                              type="button"
                              class="vlm-detail-link"
                              onclick={openVlmPromptDialog}
                              >{messages.vlmPromptDetailsLink}</button
                            >
                          </p>
                        {:else}
                          <button
                            type="button"
                            class="vlm-detail-link"
                            onclick={openVlmPromptDialog}
                            >{messages.vlmPromptDetailsLink}</button
                          >
                        {/if}
                        <button
                          type="button"
                          onclick={applyVlmGraphTypeCandidate}
                          >{messages.vlmAdoptCandidate}</button
                        >
                      </section>
                    {/if}
                  </section>
                {/if}
                <div class="edge-actions">
                  <button
                    type="button"
                    class:active={edgeEndpointEditMode === "source"}
                    onclick={() =>
                      (edgeEndpointEditMode =
                        edgeEndpointEditMode === "source" ? null : "source")}
                    >{messages.replaceSourceNode}</button
                  >
                  <button
                    type="button"
                    class:active={edgeEndpointEditMode === "target"}
                    onclick={() =>
                      (edgeEndpointEditMode =
                        edgeEndpointEditMode === "target" ? null : "target")}
                    >{messages.replaceTargetNode}</button
                  >
                  <button
                    type="button"
                    class="danger"
                    onclick={deleteSelectedGraphElement}
                    >{messages.delete}</button
                  >
                </div>
              {/if}
            {/if}
            <MarkdownDescriptionList
              items={graphTypeDescriptions}
              ariaLabel={messages.description}
              {openMarkdownLink}
            />
            <ol class="graph-list" aria-label={messages.relations}>
              {#each edges as edge (edge.edgeId)}
                <li class:selected={selectedEdgeId === edge.edgeId}>
                  <button
                    type="button"
                    data-edge-state={JSON.stringify(edge)}
                    onclick={() => selectEdge(edge.edgeId)}
                  >
                    <span
                      >{graphTypeDisplayName(
                        edge.relationTypeIds,
                        relationTypes,
                      )}</span
                    >
                    <small
                      >{nodeLabel(edge.source)} -> {nodeLabel(
                        edge.target,
                      )}</small
                    >
                  </button>
                </li>
              {/each}
            </ol>
            {#if crossPageRelations.length > 0}
              <h3>{messages.crossPageRelations}</h3>
              <ol class="graph-list cross-relation-list" aria-label={messages.crossPageRelations}>
                {#each crossPageRelations as relation (relation.relationId)}
                  <li>
                    <div class="cross-relation-item">
                      <span class="cross-relation-type">{graphTypeDisplayName(relation.relationTypeIds, relationTypes)}</span>
                      <small>{crossPageRelationLabel(relation)}</small>
                      <div class="cross-relation-endpoints">
                        {#each [relation.source, relation.target] as endpoint, index (nodeRefKey(endpoint))}
                          {@const endpointPreview = relationNodePreview(endpoint)}
                          <div class="cross-relation-endpoint">
                            {#if endpointPreview !== null}
                              {#if endpoint.taskPageId !== taskPageId && onTaskPageNavigate !== undefined}
                                <button
                                  type="button"
                                  class="cross-relation-preview-button"
                                  aria-label={qualifiedNodeLabel(endpoint)}
                                  onclick={() => onTaskPageNavigate?.(endpoint.taskPageId)}
                                >
                                  <AnnotationCropPreview
                                    imageUrl={endpointPreview.imageUrl}
                                    imageWidth={endpointPreview.imageWidth}
                                    imageHeight={endpointPreview.imageHeight}
                                    xyxyNormalized={endpointPreview.xyxyNormalized}
                                    label={qualifiedNodeLabel(endpoint)}
                                  />
                                </button>
                              {:else}
                                <AnnotationCropPreview
                                  imageUrl={endpointPreview.imageUrl}
                                  imageWidth={endpointPreview.imageWidth}
                                  imageHeight={endpointPreview.imageHeight}
                                  xyxyNormalized={endpointPreview.xyxyNormalized}
                                  label={qualifiedNodeLabel(endpoint)}
                                />
                              {/if}
                            {:else}
                              <span class="missing-node-preview" aria-hidden="true">—</span>
                            {/if}
                            <span class="node-badge">{qualifiedNodeLabel(endpoint)}</span>
                          </div>
                          {#if index === 0}<span class="endpoint-arrow" aria-hidden="true">→</span>{/if}
                        {/each}
                      </div>
                      {#if editable && vlmGraphTypeCandidateUrl !== null}
                        <section
                          class="vlm-panel cross-relation-vlm-panel"
                          aria-label={messages.vlmRelationSettings}
                        >
                          <div class="vlm-actions">
                            <button
                              type="button"
                              class="primary"
                              disabled={!canRequestVlmTarget({
                                kind: "crossPageRelation",
                                relationId: relation.relationId,
                              })}
                              onclick={() =>
                                void requestVlmGraphTypeCandidate({
                                  kind: "crossPageRelation",
                                  relationId: relation.relationId,
                                })}
                              >{messages.vlmGetCandidate}</button
                            >
                          </div>
                          {#if dirty}
                            <p class="graph-status">
                              {messages.crossPageVlmRequiresSavedState}
                            </p>
                          {:else if vlmCandidateState.status === "loading" && vlmStateTargets({ kind: "crossPageRelation", relationId: relation.relationId })}
                            <p
                              class="graph-status"
                              role="status"
                              aria-live="polite"
                            >
                              {messages.vlmGetCandidate}
                            </p>
                          {:else if vlmCandidateState.status === "failed" && vlmStateTargets({ kind: "crossPageRelation", relationId: relation.relationId })}
                            <p
                              class="graph-status vlm-error"
                              role="status"
                              aria-live="polite"
                            >
                              {vlmCandidateState.message}
                            </p>
                          {:else if vlmCandidateState.status === "succeeded" && vlmCandidateState.target.kind === "crossPageRelation" && vlmCandidateState.target.relationId === relation.relationId}
                            <section
                              class="vlm-result"
                              role="status"
                              aria-live="polite"
                            >
                              <strong
                                >{vlmCandidateTypeName(
                                  vlmCandidateState.candidate,
                                )}</strong
                              >
                              <small
                                >{Math.round(
                                  vlmCandidateState.candidate.confidence * 100,
                                )}%</small
                              >
                              {#if vlmCandidateState.candidate.reason !== ""}
                                <p class="vlm-reason">
                                  {vlmCandidateState.candidate.reason}
                                  <button
                                    type="button"
                                    class="vlm-detail-link"
                                    onclick={openVlmPromptDialog}
                                    >{messages.vlmPromptDetailsLink}</button
                                  >
                                </p>
                              {:else}
                                <button
                                  type="button"
                                  class="vlm-detail-link"
                                  onclick={openVlmPromptDialog}
                                  >{messages.vlmPromptDetailsLink}</button
                                >
                              {/if}
                              <button
                                type="button"
                                onclick={applyVlmGraphTypeCandidate}
                                >{messages.vlmAdoptCandidate}</button
                              >
                            </section>
                          {/if}
                        </section>
                      {/if}
                      {#if editable && taskPageId !== undefined && targetNodesUrlTemplate !== null}
                        <div class="cross-relation-actions">
                          <AnnotationRelationPicker
                            currentTaskPageId={taskPageId}
                            source={localNodeForCrossPageRelation(relation)}
                            stateVersion={currentStateVersion}
                            {targetPageSummaries}
                            {categories}
                            {relationTypes}
                            {targetNodesUrlTemplate}
                            {messages}
                            editingRelation={relation}
                            onAdd={replaceCrossPageRelation}
                          />
                          <button type="button" class="danger" onclick={() => deleteCrossPageRelation(relation.relationId)}>{messages.delete}</button>
                        </div>
                      {/if}
                    </div>
                  </li>
                {/each}
              </ol>
            {/if}
          </div>
          <div
            id="graph-panel-groups"
            class="graph-tabpanel"
            role="tabpanel"
            aria-labelledby="graph-tab-groups"
            tabindex="0"
            hidden={graphPanelTab !== "groups"}
          >
            {#if editable}
              <button
                type="button"
                class="primary"
                disabled={!canCreateSelectedGroup}
                onclick={createGroupFromSelection}
                >{messages.createGroup}</button
              >
            {/if}
            {#if selectedGroupRecord !== null}
              {#if editable}
                <fieldset class="type-checkboxes">
                  <legend>{messages.groupType}</legend>
                  {#each groupTypes.filter((type: AnnotationGroupType) => type.isSelectable) as groupType (groupType.id)}
                    <label>
                      <input
                        type="checkbox"
                        checked={selectedGroupTypeIds.includes(groupType.id)}
                        onchange={() => toggleSelectedGroupType(groupType.id)}
                      />
                      <span>{groupType.name}</span>
                    </label>
                  {/each}
                </fieldset>
                {#if editable && vlmGraphTypeCandidateUrl !== null}
                  <section
                    class="vlm-panel"
                    aria-label={messages.vlmRelationSettings}
                  >
                    <div class="vlm-actions">
                      <button
                        type="button"
                        class="primary"
                        disabled={!canRequestVlmGraphTypeCandidate}
                        onclick={() => void requestVlmGraphTypeCandidate()}
                        >{messages.vlmGetCandidate}</button
                      >
                    </div>
                    {#if vlmCandidateState.status === "loading" && vlmStateTargets({ kind: "group", groupId: selectedGroupRecord.groupId })}
                      <p class="graph-status" role="status" aria-live="polite">
                        {messages.vlmGetCandidate}
                      </p>
                    {:else if vlmCandidateState.status === "failed" && vlmStateTargets({ kind: "group", groupId: selectedGroupRecord.groupId })}
                      <p
                        class="graph-status vlm-error"
                        role="status"
                        aria-live="polite"
                      >
                        {vlmCandidateState.message}
                      </p>
                    {:else if vlmCandidateState.status === "succeeded" && vlmCandidateState.target.kind === "group" && vlmCandidateState.target.groupId === selectedGroupRecord.groupId}
                      <section
                        class="vlm-result"
                        role="status"
                        aria-live="polite"
                      >
                        <strong
                          >{vlmCandidateTypeName(
                            vlmCandidateState.candidate,
                          )}</strong
                        >
                        <small
                          >{Math.round(
                            vlmCandidateState.candidate.confidence * 100,
                          )}%</small
                        >
                        {#if vlmCandidateState.candidate.reason !== ""}
                          <p class="vlm-reason">
                            {vlmCandidateState.candidate.reason}
                            <button
                              type="button"
                              class="vlm-detail-link"
                              onclick={openVlmPromptDialog}
                              >{messages.vlmPromptDetailsLink}</button
                            >
                          </p>
                        {:else}
                          <button
                            type="button"
                            class="vlm-detail-link"
                            onclick={openVlmPromptDialog}
                            >{messages.vlmPromptDetailsLink}</button
                          >
                        {/if}
                        <button
                          type="button"
                          onclick={applyVlmGraphTypeCandidate}
                          >{messages.vlmAdoptCandidate}</button
                        >
                      </section>
                    {/if}
                  </section>
                {/if}
                <div class="group-actions">
                  <button
                    type="button"
                    disabled={selectedBoxIds.length === 0 &&
                      selectedMemberGroupIds.length === 0}
                    onclick={addSelectionToSelectedGroup}
                    >{messages.addMembers}</button
                  >
                  <button
                    type="button"
                    class="danger"
                    onclick={deleteSelectedGraphElement}
                    >{messages.delete}</button
                  >
                </div>
              {/if}
              <section class="group-members" aria-label={messages.groupMembers}>
                <h3>{messages.groupMembers}</h3>
                <ol>
                  {#each selectedGroupRecord.members as member, index (member.memberId)}
                    <li>
                      <span>{memberLabel(member)}</span>
                      {#if editable}
                        <button
                          type="button"
                          disabled={index === 0}
                          aria-label={messages.moveUp}
                          onclick={() =>
                            moveGroupMember(
                              selectedGroupRecord.groupId,
                              member.memberId,
                              -1,
                            )}>↑</button
                        >
                        <button
                          type="button"
                          disabled={index ===
                            selectedGroupRecord.members.length - 1}
                          aria-label={messages.moveDown}
                          onclick={() =>
                            moveGroupMember(
                              selectedGroupRecord.groupId,
                              member.memberId,
                              1,
                            )}>↓</button
                        >
                        <button
                          type="button"
                          aria-label={messages.delete}
                          onclick={() =>
                            removeGroupMember(
                              selectedGroupRecord.groupId,
                              member.memberId,
                            )}>{messages.delete}</button
                        >
                      {/if}
                    </li>
                  {/each}
                </ol>
              </section>
            {/if}
            <MarkdownDescriptionList
              items={graphTypeDescriptions}
              ariaLabel={messages.description}
              {openMarkdownLink}
            />
            <ol class="graph-list" aria-label={messages.groups}>
              {#each groups as group (group.groupId)}
                <li
                  class:selected={selectedGroupId === group.groupId ||
                    selectedMemberGroupIds.includes(group.groupId)}
                  class:source-node={isSourceGroupId(group.groupId)}
                >
                  <button
                    type="button"
                    data-group-state={JSON.stringify(group)}
                    disabled={editable &&
                      selectedGroupId !== null &&
                      selectedGroupId !== group.groupId &&
                      !selectedMemberGroupIds.includes(group.groupId) &&
                      !canAddGroupMember(selectedGroupId, group.groupId)}
                    onclick={(event) =>
                      selectGroup(group.groupId, event.shiftKey)}
                  >
                    <span>{groupDisplayName(group)}</span>
                    <small>{messages.memberCount}: {group.members.length}</small
                    >
                  </button>
                </li>
              {/each}
            </ol>
          </div>
        </section>
      {/if}
      <MarkdownDescriptionList
        items={selectedCategoryDescriptions}
        ariaLabel={messages.description}
        {openMarkdownLink}
      />
      {#if categoryCountSummary.length > 0}
        <section
          class="category-summary category-filter-summary"
          aria-label={messages.categorySummary}
        >
          <div class="category-summary-header">
            <h3>{messages.categorySummary}</h3>
            <div class="category-selection-actions">
              <button
                type="button"
                disabled={allCategoriesSelected}
                onclick={() => setVisibleCategories(null)}
                >{messages.selectAllCategories}</button
              >
              <button
                type="button"
                disabled={noCategoriesSelected}
                onclick={() => setVisibleCategories([])}
                >{messages.deselectAllCategories}</button
              >
            </div>
          </div>
          <ul>
            {#each categoryCountSummary as item (item.key)}
              <li>
                <button
                  type="button"
                  aria-pressed={isCategoryVisible(item.key)}
                  onclick={() => toggleCategoryVisibility(item.key)}
                  style:--summary-color={item.color}
                  style:--summary-bg={categoryCountBackground(item)}
                >
                  <span class="category-selection-mark" aria-hidden="true"
                    >{isCategoryVisible(item.key) ? "✓" : ""}</span
                  >
                  <span>{item.name}</span>
                  <strong>{item.count}</strong>
                </button>
              </li>
            {/each}
          </ul>
        </section>
      {/if}
      <section class="box-filter-panel" aria-label={messages.filters}>
        <button
          type="button"
          class="box-preview-toggle"
          aria-pressed={showBoxPreviews}
          onclick={() => (showBoxPreviews = !showBoxPreviews)}
        >
          {showBoxPreviews
            ? messages.hideBoxPreviews
            : messages.showBoxPreviews}
        </button>
        <label>
          <span>{messages.order}</span>
          <select bind:value={boxSortOrder}>
            <option value="document">{messages.documentOrder}</option>
            <option value="area_desc">{messages.areaDescending}</option>
            <option value="area_asc">{messages.areaAscending}</option>
            <option value="coordinate_asc"
              >{messages.coordinateAscending}</option
            >
            <option value="coordinate_desc"
              >{messages.coordinateDescending}</option
            >
          </select>
        </label>
      </section>
      <ol
        class={["box-list", !showBoxPreviews && "preview-disabled"]}
        aria-label={messages.annotationBoxes}
      >
        {#each visibleBoxes as box (box.boxId)}
          <li
            class:selected={selectedBoxIds.includes(box.boxId)}
            class:group-member={selectedGroupMemberBoxIds.includes(box.boxId)}
            class:source-node={isSourceBoxId(box.boxId)}
          >
            <!-- WAI-ARIA: https://www.w3.org/TR/wai-aria/#aria-pressed 選択状態を保持するbuttonなのでaria-pressedでon/offを伝える。aria-selectedはbutton roleでは使用しない。 -->
            <button
              type="button"
              aria-pressed={selectedBoxIds.includes(box.boxId)}
              data-box-id={box.boxId}
              data-box-state={JSON.stringify(box)}
              data-box-x1-normalized={box.xyxyNormalized[0]}
              data-box-y1-normalized={box.xyxyNormalized[1]}
              data-box-x2-normalized={box.xyxyNormalized[2]}
              data-box-y2-normalized={box.xyxyNormalized[3]}
              onclick={(event) => handleBoxNodeClick(box.boxId, event.shiftKey)}
              style:--box-bg={boxListBackground(box)}
            >
              {#if showBoxPreviews}
                <span class="box-preview" aria-hidden="true">
                  <span
                    class="box-preview-crop"
                    style={boxPreviewCropStyle(box)}
                  ></span>
                </span>
              {/if}
              <span class="box-details">
                <span>{box.categoryIds.length > 1 ? messages.complex : categoryNames(box)}</span>
                {#if box.text !== null}
                  <span class="box-text">{box.text}</span>
                {/if}
                <small>
                  <span>{boxSizeText(box)}</span>
                  <span>{messages.position}: {boxPosition(box)}</span>
                </small>
              </span>
            </button>
          </li>
        {/each}
      </ol>
    </aside>
  </div>
  <AnnotationToolbar
    {scale}
    dirty={(dirty || considerationDirty) && !conflictBlocked}
    {editable}
    canSave={(editable || considerationEditable) && considerationSaveStatus !== "loading"}
    notice={considerationError ?? notice}
    {messages}
    {sidebarId}
    sidebarOpen={displaySettings.sidebarOpen}
    onToggleSidebar={() => (displaySettings.sidebarOpen = !displaySettings.sidebarOpen)}
    onZoomOut={() => setScaleAroundViewportCenter(scale / 1.25)}
    onZoomIn={() => setScaleAroundViewportCenter(scale * 1.25)}
    onFit={fitImageToViewport}
    onReset={() => setScaleAroundViewportCenter(1)}
    canUndo={(history?.past.length ?? 0) > 0}
    canRedo={(history?.future.length ?? 0) > 0}
    showSave={saveUrl !== null}
    onUndo={undo}
    onRedo={redo}
    onSave={() => void saveAllChanges()}
  />
</div>

<div
  class="save-toast"
  popover="manual"
  role="status"
  aria-live="polite"
  bind:this={saveToast}
>
  <span>{messages.saveSucceeded}</span>
  <button type="button" onclick={closeSaveToast}>{messages.close}</button>
</div>

<dialog
  class="vlm-prompt-dialog"
  aria-labelledby="vlm-prompt-dialog-title"
  bind:this={vlmPromptDialog}
>
  {#if vlmCandidateState.status === "succeeded"}
    <form method="dialog" class="vlm-prompt-dialog-content">
      <div class="vlm-prompt-dialog-header">
        <h2 id="vlm-prompt-dialog-title">{messages.vlmPromptPreview}</h2>
        <button type="submit" class="vlm-prompt-close">
          {messages.close}
        </button>
      </div>
      <img
        src={vlmCandidateState.promptPreview.imageDataUrl}
        alt={messages.vlmPromptImage}
      />
      <div class="vlm-prompt-field">
        <span>{messages.vlmPromptImage}</span>
        <textarea
          aria-label={messages.vlmPromptImage}
          readonly
          rows="4"
          value={vlmCandidateState.promptPreview.imageDataUrl}></textarea>
      </div>
      <div class="vlm-prompt-field">
        <span>{messages.vlmSystemPrompt}</span>
        <textarea
          aria-label={messages.vlmSystemPrompt}
          readonly
          rows="6"
          value={vlmCandidateState.promptPreview.systemPrompt}></textarea>
      </div>
      <div class="vlm-prompt-field">
        <span>{messages.vlmUserPrompt}</span>
        <textarea
          aria-label={messages.vlmUserPrompt}
          readonly
          rows="10"
          value={vlmCandidateState.promptPreview.userPrompt}></textarea>
      </div>
      <div class="vlm-prompt-field">
        <span>{messages.vlmPromptMetadata}</span>
        <textarea
          aria-label={messages.vlmPromptMetadata}
          readonly
          rows="8"
          value={buildVlmPromptMetadataText(vlmCandidateState.promptPreview)}
        ></textarea>
      </div>
    </form>
  {/if}
</dialog>

<dialog class="vlm-prompt-dialog" aria-labelledby="conflict-dialog-title" bind:this={conflictDialog}>
  <div class="vlm-prompt-dialog-content">
    <h2 id="conflict-dialog-title">{messages.editConflictTitle}</h2>
    <p>{messages.conflict}</p>
    <p>{messages.conflictKeepEditsHelp}</p>
    <div class="edge-actions">
      <button type="button" onclick={keepConflictingEdits}>{messages.keepEdits}</button>
      <button type="button" class="danger" onclick={() => void discardConflictingEdits()}>{messages.discardAndReload}</button>
    </div>
  </div>
</dialog>

<style>
  .editor-shell {
    display: grid;
    grid-template-rows: minmax(0, 1fr) auto;
    height: var(--annotation-editor-height, 100dvh);
    min-height: 0;
    min-width: 0;
  }
  .save-toast {
    position: fixed;
    inset: 18px 18px auto auto;
    margin: 0;
    align-items: center;
    gap: 12px;
    border: 1px solid #0f766e;
    border-radius: 8px;
    background: #f0fdfa;
    padding: 10px 12px;
    color: #134e4a;
    box-shadow: 0 10px 30px rgba(15, 23, 42, 0.2);
  }
  .save-toast:popover-open {
    display: flex;
  }
  .save-toast button {
    border-color: #0f766e;
    background: #ffffff;
    color: #134e4a;
  }
  .canvas-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 370px;
    min-height: 0;
    min-width: 0;
  }
  .canvas-row.sidebar-closed {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
  }
  .scroll-host {
    position: relative;
    min-height: 0;
    overflow: auto;
    background: #e8edf3;
    overscroll-behavior: contain;
    touch-action: none;
  }
  .stage-host {
    min-width: 1px;
    min-height: 1px;
  }
  .hover-card {
    position: fixed;
    z-index: 19;
    display: grid;
    max-width: 280px;
    gap: 4px;
    padding: 8px 10px;
    border: 1px solid #334155;
    border-radius: 8px;
    background: #111827;
    color: #ffffff;
    box-shadow: 0 8px 24px rgba(15, 23, 42, 0.22);
    pointer-events: none;
  }
  .hover-card strong,
  .hover-card span {
    overflow-wrap: anywhere;
  }
  .hover-card-text {
    white-space: pre-wrap;
  }
  .context-menu {
    position: fixed;
    z-index: 20;
    display: grid;
    box-sizing: border-box;
    width: min(240px, calc(100dvw - 16px));
    max-height: min(420px, calc(100dvh - 16px));
    overflow-y: auto;
    overscroll-behavior: contain;
    touch-action: pan-y;
    gap: 4px;
    padding: 6px;
    border: 1px solid #aab4c2;
    border-radius: 8px;
    background: #ffffff;
    box-shadow: 0 8px 24px rgba(15, 23, 42, 0.18);
  }
  .context-menu button {
    width: 100%;
    min-width: 0;
    text-align: left;
  }
  .context-menu .category-option,
  .context-menu .alias-option {
    display: grid;
    grid-template-columns: 12px minmax(0, 1fr);
    align-items: center;
    gap: 8px;
  }
  .context-menu button span {
    overflow-wrap: anywhere;
  }
  .context-menu .category-option[aria-pressed="true"],
  .context-menu .category-option[aria-pressed="mixed"] {
    border-color: var(--option-color);
    background: var(--option-background);
  }
  .category-swatch,
  .alias-swatches {
    align-self: stretch;
    min-height: 20px;
    border-radius: 3px;
  }
  .category-swatch {
    background: var(--option-color);
  }
  .category-swatch.mixed {
    background: repeating-linear-gradient(
      135deg,
      var(--option-color) 0 4px,
      transparent 4px 8px
    );
  }
  .alias-swatches {
    display: flex;
    overflow: hidden;
  }
  .alias-swatches span {
    flex: 1;
    min-width: 2px;
  }
  .side-panel {
    box-sizing: border-box;
    min-width: 0;
    max-width: 100%;
    min-height: 0;
    overflow: auto;
    border-left: 1px solid #d8dee8;
    background: #ffffff;
    padding: 12px;
  }
  .display-settings {
    margin-bottom: 14px;
    border-bottom: 1px solid #d8dee8;
    padding-bottom: 12px;
  }
  .display-settings summary {
    cursor: pointer;
    font-weight: 600;
  }
  .display-setting {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 4px 8px;
    margin-top: 12px;
  }
  .display-setting input {
    grid-column: 1 / -1;
    width: 100%;
    margin: 0;
    accent-color: #0f766e;
  }
  .display-setting-value {
    font-variant-numeric: tabular-nums;
  }
  .side-panel section,
  .side-panel label,
  .graph-panel,
  .category-summary,
  .box-filter-panel,
  .box-list,
  .graph-list,
  .group-members {
    box-sizing: border-box;
    min-width: 0;
    max-width: 100%;
  }
  .sidebar-controls {
    display: grid;
    gap: 10px;
    margin-bottom: 14px;
    border-bottom: 1px solid #d8dee8;
    padding-bottom: 12px;
  }
  .mode-panel {
    display: grid;
    gap: 8px;
    margin-bottom: 14px;
    border-bottom: 1px solid #d8dee8;
    padding-bottom: 12px;
  }
  .sidebar-controls :global(*) {
    box-sizing: border-box;
    min-width: 0;
    max-width: 100%;
  }
  .sidebar-controls :global(a),
  .sidebar-controls :global(p),
  .sidebar-controls :global(h1),
  .sidebar-controls :global(span) {
    overflow-wrap: anywhere;
  }
  .sidebar-controls :global(select),
  .sidebar-controls :global(input) {
    width: 100%;
    min-width: 0;
    max-width: 100%;
  }
  .sidebar-controls :global(.load-form) {
    display: grid;
    gap: 8px;
  }
  .sidebar-controls :global(.field) {
    display: grid;
    gap: 4px;
  }
  .sidebar-controls :global(.load-message) {
    margin: 0;
    border-radius: 6px;
    background: #fef9c3;
    padding: 8px;
  }
  .box-text-editor {
    display: grid;
    gap: 4px;
  }
  .box-text-editor textarea {
    min-height: 6em;
    resize: vertical;
    line-height: 1.5;
  }
  .side-panel button,
  .side-panel select,
  .side-panel input {
    box-sizing: border-box;
    min-width: 0;
    max-width: 100%;
    white-space: normal;
  }
  .mode-toggle,
  .tab-row {
    display: inline-flex;
    width: 100%;
    min-width: 0;
    max-width: 100%;
    align-items: center;
    gap: 4px;
  }
  .tab-row {
    flex-wrap: wrap;
  }
  .mode-toggle button,
  .tab-row button {
    flex: 1 1 0;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .mode-toggle button.active,
  .tab-row button.active,
  .edge-actions button.active {
    border-color: #0f766e;
    background: #e6f5f3;
  }
  .graph-panel {
    display: grid;
    gap: 10px;
    margin-bottom: 14px;
    border-bottom: 1px solid #d8dee8;
    padding-bottom: 12px;
  }
  .graph-panel label {
    display: grid;
    gap: 4px;
    font-size: 0.85rem;
    color: #475569;
  }
  .graph-panel input:not([type="checkbox"]) {
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    border: 1px solid #aab4c2;
    border-radius: 6px;
    background: #ffffff;
    padding: 7px 8px;
    color: #111827;
  }
  .type-checkboxes {
    display: grid;
    gap: 7px;
    margin: 0;
    padding: 9px;
    border: 1px solid #cbd5e1;
    border-radius: 6px;
    accent-color: #2563eb;
  }
  .type-checkboxes legend {
    padding: 0 4px;
    color: #334155;
    font-size: 0.85rem;
    font-weight: 700;
  }
  .type-checkboxes label {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    color: #1f2937;
  }
  .graph-status {
    margin: 0;
    border-radius: 6px;
    background: #eef6ff;
    padding: 8px;
    color: #334155;
    overflow-wrap: anywhere;
  }
  .graph-source-picker {
    display: grid;
    gap: 6px;
  }
  .graph-tabpanel {
    display: grid;
    gap: 10px;
  }
  .graph-tabpanel[hidden] {
    display: none;
  }
  .source-status {
    display: grid;
    gap: 3px;
    border: 1px solid #dc2626;
    background: #fef2f2;
    color: #7f1d1d;
  }
  .source-status span {
    font-size: 0.78rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .source-status strong {
    min-width: 0;
    overflow-wrap: anywhere;
    color: #991b1b;
  }
  .source-status small {
    color: #7f1d1d;
  }
  .edge-actions,
  .group-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
  }
  .edge-actions {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .edge-actions button,
  .group-actions button {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .edge-actions .danger,
  .group-actions .danger {
    border-color: #b91c1c;
    color: #991b1b;
  }
  .vlm-panel {
    display: grid;
    gap: 8px;
    border: 1px solid #d8dee8;
    border-radius: 6px;
    padding: 8px;
  }
  .vlm-actions {
    display: grid;
    gap: 6px;
  }
  .vlm-actions button {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .vlm-error {
    border: 1px solid #b91c1c;
    background: #fef2f2;
    color: #991b1b;
  }
  .vlm-result {
    display: grid;
    gap: 6px;
    min-width: 0;
    border-radius: 6px;
    background: #f8fafc;
    padding: 8px;
  }
  .vlm-result strong,
  .vlm-result p {
    margin: 0;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .vlm-result small {
    color: #475569;
  }
  .vlm-reason {
    line-height: 1.45;
  }
  .vlm-detail-link {
    display: inline;
    width: auto;
    min-width: 0;
    border: 0;
    background: transparent;
    padding: 0 0 0 4px;
    color: #0f766e;
    font: inherit;
    text-align: left;
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  .vlm-detail-link:hover {
    background: transparent;
    color: #115e59;
  }
  .vlm-detail-link:focus-visible {
    outline: 2px solid #0f766e;
    outline-offset: 2px;
  }
  .vlm-prompt-dialog {
    box-sizing: border-box;
    width: min(920px, calc(100dvw - 32px));
    max-height: calc(100dvh - 32px);
    overflow: hidden;
    border: 1px solid #aab4c2;
    border-radius: 8px;
    padding: 0;
    background: #ffffff;
    color: #111827;
  }
  .vlm-prompt-dialog::backdrop {
    background: rgba(15, 23, 42, 0.42);
  }
  .vlm-prompt-dialog-content {
    display: grid;
    min-width: 0;
    max-height: calc(100dvh - 32px);
    gap: 12px;
    overflow: auto;
    padding: 16px;
  }
  .vlm-prompt-dialog-header {
    display: flex;
    align-items: start;
    justify-content: space-between;
    gap: 12px;
  }
  .vlm-prompt-dialog-header h2 {
    margin: 0;
    font-size: 1.1rem;
  }
  .vlm-prompt-close {
    width: auto;
  }
  .vlm-prompt-dialog img {
    width: 100%;
    max-height: min(360px, 42dvh);
    object-fit: contain;
    border: 1px solid #d8dee8;
    border-radius: 6px;
    background: #ffffff;
  }
  .vlm-prompt-field {
    display: grid;
    min-width: 0;
    gap: 4px;
  }
  .vlm-prompt-field span {
    color: #475569;
    font-size: 0.82rem;
    font-weight: 700;
  }
  .vlm-prompt-field textarea {
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    resize: vertical;
    border: 1px solid #aab4c2;
    border-radius: 6px;
    padding: 7px 8px;
    font:
      0.78rem/1.35 ui-monospace,
      SFMono-Regular,
      Menlo,
      Monaco,
      Consolas,
      "Liberation Mono",
      "Courier New",
      monospace;
    overflow-wrap: anywhere;
  }
  .graph-list {
    display: grid;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .graph-list li {
    display: grid;
    gap: 5px;
  }
  .graph-list li button {
    box-sizing: border-box;
    display: grid;
    width: 100%;
    min-width: 0;
    gap: 3px;
    text-align: left;
  }
  .graph-list li small {
    color: #64748b;
    overflow-wrap: anywhere;
  }
  .cross-relation-item {
    display: grid;
    gap: 8px;
    border: 1px solid #cbd5e1;
    border-radius: 8px;
    background: #ffffff;
    padding: 9px;
  }
  .cross-relation-list {
    gap: 10px;
  }
  .cross-relation-type {
    font-weight: 700;
  }
  .cross-relation-endpoints {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: 6px;
  }
  .cross-relation-endpoint {
    display: grid;
    min-width: 0;
    justify-items: center;
    gap: 4px;
  }
  .graph-list li .cross-relation-preview-button {
    display: block;
    width: auto;
    border-color: transparent;
    border-radius: 8px;
    background: transparent;
    padding: 2px;
  }
  .graph-list li .cross-relation-preview-button:hover {
    border-color: #94a3b8;
    background: #f1f5f9;
  }
  .graph-list li .cross-relation-preview-button:focus-visible {
    outline: 2px solid #2563eb;
    outline-offset: 2px;
  }
  .missing-node-preview {
    display: flex;
    width: 76px;
    height: 57px;
    align-items: center;
    justify-content: center;
    border: 1px solid rgb(51 65 85 / 22%);
    border-radius: 6px;
    color: #94a3b8;
    background: #f8fafc;
  }
  .node-badge {
    min-width: 0;
    overflow-wrap: anywhere;
    text-align: center;
  }
  .endpoint-arrow {
    color: #64748b;
  }
  .cross-relation-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
  }
  .cross-relation-actions :global(button) {
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
  }
  .cross-relation-actions > .danger {
    border-color: #b91c1c;
    color: #991b1b;
  }
  .group-members {
    display: grid;
    gap: 8px;
    border: 1px solid #d8dee8;
    border-radius: 6px;
    padding: 8px;
  }
  .group-members h3 {
    margin: 0;
    font-size: 0.9rem;
  }
  .group-members ol {
    display: grid;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .group-members li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto auto;
    gap: 5px;
    align-items: center;
  }
  .group-members li span {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .graph-list li.selected button {
    border-color: #0f766e;
    box-shadow: inset 0 0 0 1px #0f766e;
  }
  .graph-list li.source-node button {
    border-color: #dc2626;
    background: #fef2f2;
    box-shadow: inset 0 0 0 1px #dc2626;
  }
  .category-summary {
    display: grid;
    gap: 8px;
    margin: 12px 0;
    border-top: 1px solid #d8dee8;
    padding-top: 12px;
  }
  .graph-summary {
    margin: 0;
    border-top: 0;
    padding-top: 0;
  }
  .category-summary h3 {
    margin: 0;
    font-size: 0.9rem;
    color: #334155;
  }
  .category-summary ul {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .category-summary li,
  .category-filter-summary li button {
    box-sizing: border-box;
    display: flex;
    max-width: 100%;
    height: 30px;
    min-width: 0;
    align-items: center;
    gap: 6px;
    border: 1px solid var(--summary-color);
    border-radius: 6px;
    background: var(--summary-bg);
    padding: 0 7px;
    line-height: 1;
  }
  .category-filter-summary li {
    height: auto;
    border: 0;
    background: transparent;
    padding: 0;
  }
  .category-summary-header,
  .category-selection-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .category-summary-header {
    justify-content: space-between;
  }
  .category-selection-actions button {
    padding: 4px 6px;
    font-size: 0.75rem;
  }
  .category-summary .category-selection-mark {
    flex: 0 0 1em;
    font-weight: 700;
  }
  .category-filter-summary li button:focus-visible {
    outline: 3px solid #2563eb;
    outline-offset: 2px;
  }
  .category-summary li span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .category-summary li strong {
    flex: 0 0 auto;
    font-size: 0.85rem;
    line-height: 1;
    color: #111827;
  }
  .box-filter-panel {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
    margin: 14px 0 10px;
  }
  .box-filter-panel label {
    display: grid;
    gap: 4px;
    font-size: 0.8rem;
    color: #475569;
  }
  .box-filter-panel select {
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    border: 1px solid #aab4c2;
    border-radius: 6px;
    background: #ffffff;
    padding: 7px 8px;
    color: #111827;
  }
  .box-preview-toggle {
    width: 100%;
    justify-content: center;
  }
  .box-list {
    display: grid;
    gap: 6px;
  }
  .box-list li button {
    box-sizing: border-box;
    display: grid;
    width: 100%;
    min-width: 0;
    grid-template-columns: 76px minmax(0, 1fr);
    gap: 8px;
    align-items: center;
    background: var(--box-bg);
    text-align: left;
  }
  .box-list.preview-disabled li button {
    grid-template-columns: minmax(0, 1fr);
  }
  .box-preview {
    display: flex;
    width: 76px;
    aspect-ratio: 4/3;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    border: 1px solid rgba(51, 65, 85, 0.22);
    border-radius: 6px;
    background-color: #ffffff;
  }
  .box-preview-crop {
    display: block;
    flex: 0 0 auto;
    background-repeat: no-repeat;
  }
  .box-details {
    display: grid;
    min-width: 0;
    gap: 3px;
  }
  .box-text {
    display: -webkit-box;
    overflow: hidden;
    color: #334155;
    font-size: 0.78rem;
    line-height: 1.25;
    overflow-wrap: anywhere;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }
  .box-list li.group-member button {
    border-color: #f59e0b;
    background: linear-gradient(90deg, rgba(245, 158, 11, 0.18), var(--box-bg));
  }
  .box-list li.source-node button {
    border-color: #dc2626;
    background: linear-gradient(90deg, rgba(220, 38, 38, 0.18), var(--box-bg));
    box-shadow: inset 0 0 0 1px #dc2626;
  }
  .box-list li.group-member button::before {
    content: "";
    display: block;
    width: 6px;
    height: 100%;
    border-radius: 999px;
    background: #f59e0b;
    grid-row: 1;
    align-self: stretch;
  }
  .box-list li.group-member button {
    grid-template-columns: 6px 76px minmax(0, 1fr);
  }
  .box-list.preview-disabled li.group-member button {
    grid-template-columns: 6px minmax(0, 1fr);
  }
  .box-list li span {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .box-list li small {
    display: grid;
    gap: 2px;
    line-height: 1.35;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  ol {
    list-style: none;
    padding: 0;
  }
  li small {
    color: #64748b;
  }
  li.selected button {
    border-color: #0f766e;
    box-shadow: inset 0 0 0 1px #0f766e;
  }

  @media (max-width: 720px) {
    .canvas-row {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr) minmax(180px, 34dvh);
    }
    .side-panel {
      border-top: 1px solid #d8dee8;
      border-left: 0;
    }
  }
</style>
