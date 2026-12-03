import type {
  AnnotationPreviewResponse,
  AnnotationBox,
  AnnotationGraphGroup,
  AnnotationGraphGroupMember,
  AnnotationSaveResponse,
  AnnotationTargetPageResponse,
} from "$lib/types/domain";

export function parseAnnotationPreviewResponse(
  value: unknown,
): AnnotationPreviewResponse | null {
  return isPreviewResponse(value) ? value : null;
}

function isPreviewResponse(value: unknown): value is AnnotationPreviewResponse {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, [
      "documentState",
      "selectedTarget",
      "selectedTask",
      "relations",
    ]) ||
    typeof value.selectedTarget !== "string"
  )
    return false;
  const document = value.documentState;
  if (
    !isRecord(document) ||
    !hasOnlyKeys(document, [
      "documentFolder",
      "pageFileName",
      "imageUrl",
      "imageWidth",
      "imageHeight",
      "boxes",
      "groups",
      "edges",
    ]) ||
    typeof document.documentFolder !== "string" ||
    typeof document.pageFileName !== "string" ||
    typeof document.imageUrl !== "string" ||
    !isNullableNumber(document.imageWidth) ||
    !isNullableNumber(document.imageHeight) ||
    !Array.isArray(document.boxes) ||
    !document.boxes.every(isBox) ||
    !Array.isArray(document.groups) ||
    !document.groups.every(isGroup) ||
    !Array.isArray(document.edges) ||
    !document.edges.every(isPreviewEdge)
  )
    return false;
  if (
    value.selectedTask !== null &&
    (!isRecord(value.selectedTask) ||
      !hasOnlyKeys(value.selectedTask, ["taskId", "taskPageId"]) ||
      typeof value.selectedTask.taskId !== "string" ||
      typeof value.selectedTask.taskPageId !== "string")
  )
    return false;
  return (
    Array.isArray(value.relations) &&
    value.relations.every(
      (relation) =>
        isRecord(relation) &&
        hasOnlyKeys(relation, [
          "relationId",
          "relationTypeIds",
          "source",
          "target",
        ]) &&
        typeof relation.relationId === "string" &&
        Array.isArray(relation.relationTypeIds) &&
        relation.relationTypeIds.every((id) => typeof id === "string") &&
        isPreviewNodeRef(relation.source) &&
        isPreviewNodeRef(relation.target),
    )
  );
}

function isPreviewEdge(value: unknown): boolean {
  return (
    isRecord(value) &&
    hasOnlyKeys(value, ["edgeId", "relationTypeIds", "source", "target"]) &&
    typeof value.edgeId === "string" &&
    Array.isArray(value.relationTypeIds) &&
    value.relationTypeIds.every((id) => typeof id === "string") &&
    isPreviewNode(value.source) &&
    isPreviewNode(value.target)
  );
}

function isPreviewNode(value: unknown): boolean {
  return (
    isRecord(value) &&
    (value.nodeType === "box"
      ? hasOnlyKeys(value, ["nodeType", "boxId"]) &&
        typeof value.boxId === "string"
      : value.nodeType === "group" &&
        hasOnlyKeys(value, ["nodeType", "groupId"]) &&
        typeof value.groupId === "string")
  );
}

function isPreviewNodeRef(value: unknown): boolean {
  return (
    isRecord(value) &&
    hasOnlyKeys(value, ["taskPageId", "nodeType", "nodeId"]) &&
    typeof value.taskPageId === "string" &&
    (value.nodeType === "box" || value.nodeType === "group") &&
    typeof value.nodeId === "string"
  );
}

export function parseAnnotationSaveError(value: unknown): string | null {
  if (
    !isRecord(value) ||
    !isRecord(value.error) ||
    (typeof value.error.code !== "string" || !["unknown_categories", "image_unavailable", "image_too_large"].includes(value.error.code)) ||
    typeof value.error.reason !== "string"
  )
    return null;
  return value.error.reason;
}

export function parseAnnotationSaveResponse(
  value: unknown,
): AnnotationSaveResponse | null {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, [
      "unchanged",
      "stateVersion",
      "scopeFingerprint",
      "savedAt",
    ])
  )
    return null;
  if (
    typeof value.unchanged !== "boolean" ||
    !Number.isInteger(value.stateVersion) ||
    Number(value.stateVersion) < 0
  )
    return null;
  if (
    typeof value.scopeFingerprint !== "string" ||
    !/^[0-9a-f]{64}$/.test(value.scopeFingerprint)
  )
    return null;
  if (value.savedAt !== null && typeof value.savedAt !== "string") return null;
  return value as AnnotationSaveResponse;
}

export function parseAnnotationTargetPageResponse(
  value: unknown,
): AnnotationTargetPageResponse | null {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, ["stateVersion", "taskPage", "document"]) ||
    !Number.isInteger(value.stateVersion) ||
    Number(value.stateVersion) < 0
  )
    return null;
  if (
    !isRecord(value.taskPage) ||
    !hasOnlyKeys(value.taskPage, ["id", "fileName", "taskPageOrder"]) ||
    typeof value.taskPage.id !== "string" ||
    typeof value.taskPage.fileName !== "string" ||
    !Number.isInteger(value.taskPage.taskPageOrder)
  )
    return null;
  if (
    !isRecord(value.document) ||
    !hasOnlyKeys(value.document, [
      "imageUrl",
      "imageWidth",
      "imageHeight",
      "boxes",
      "groups",
    ]) ||
    typeof value.document.imageUrl !== "string" ||
    !isNullableNumber(value.document.imageWidth) ||
    !isNullableNumber(value.document.imageHeight) ||
    !Array.isArray(value.document.boxes) ||
    !value.document.boxes.every(isBox) ||
    !Array.isArray(value.document.groups) ||
    !value.document.groups.every(isGroup)
  )
    return null;
  return value as AnnotationTargetPageResponse;
}

function isBox(value: unknown): value is AnnotationBox {
  return (
    isRecord(value) &&
    hasOnlyKeys(value, [
      "boxId",
      "xyxyNormalized",
      "categoryIds",
      "confidence",
      "text",
    ]) &&
    typeof value.boxId === "string" &&
    Array.isArray(value.xyxyNormalized) &&
    value.xyxyNormalized.length === 4 &&
    value.xyxyNormalized.every(
      (part) => typeof part === "number" && Number.isFinite(part),
    ) &&
    Array.isArray(value.categoryIds) &&
    value.categoryIds.every((id) => typeof id === "string") &&
    typeof value.confidence === "number" &&
    Number.isFinite(value.confidence) &&
    (value.text === null || typeof value.text === "string")
  );
}

function isGroup(value: unknown): value is AnnotationGraphGroup {
  return (
    isRecord(value) &&
    hasOnlyKeys(value, ["groupId", "groupTypeIds", "members"]) &&
    typeof value.groupId === "string" &&
    Array.isArray(value.groupTypeIds) &&
    value.groupTypeIds.every((id) => typeof id === "string") &&
    Array.isArray(value.members) &&
    value.members.every(isMember)
  );
}

function isMember(value: unknown): value is AnnotationGraphGroupMember {
  if (
    !isRecord(value) ||
    typeof value.memberId !== "string" ||
    !Number.isInteger(value.memberOrder)
  )
    return false;
  return value.memberType === "box"
    ? hasOnlyKeys(value, [
        "memberId",
        "memberType",
        "memberBoxId",
        "memberOrder",
      ]) && typeof value.memberBoxId === "string"
    : value.memberType === "group" &&
        hasOnlyKeys(value, [
          "memberId",
          "memberType",
          "memberGroupId",
          "memberOrder",
        ]) &&
        typeof value.memberGroupId === "string";
}

function isNullableNumber(value: unknown): value is number | null {
  return (
    value === null || (typeof value === "number" && Number.isFinite(value))
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: string[]): boolean {
  return (
    Object.keys(value).length === keys.length &&
    Object.keys(value).every((key) => keys.includes(key))
  );
}
