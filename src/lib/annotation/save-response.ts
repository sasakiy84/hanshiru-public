import type { AnnotationBox, AnnotationGraphGroup, AnnotationGraphGroupMember, AnnotationSaveResponse, AnnotationTargetPageResponse } from "$lib/types/domain";

export function parseAnnotationSaveResponse(value: unknown): AnnotationSaveResponse | null {
  if (!isRecord(value) || !hasOnlyKeys(value, ["unchanged", "stateVersion", "scopeFingerprint", "savedAt"])) return null;
  if (typeof value.unchanged !== "boolean" || !Number.isInteger(value.stateVersion) || Number(value.stateVersion) < 0) return null;
  if (typeof value.scopeFingerprint !== "string" || !/^[0-9a-f]{64}$/.test(value.scopeFingerprint)) return null;
  if (value.savedAt !== null && typeof value.savedAt !== "string") return null;
  return value as AnnotationSaveResponse;
}

export function parseAnnotationTargetPageResponse(value: unknown): AnnotationTargetPageResponse | null {
  if (!isRecord(value) || !hasOnlyKeys(value, ["stateVersion", "taskPage", "document"]) || !Number.isInteger(value.stateVersion) || Number(value.stateVersion) < 0) return null;
  if (!isRecord(value.taskPage) || !hasOnlyKeys(value.taskPage, ["id", "fileName", "taskPageOrder"]) || typeof value.taskPage.id !== "string" || typeof value.taskPage.fileName !== "string" || !Number.isInteger(value.taskPage.taskPageOrder)) return null;
  if (!isRecord(value.document) || !hasOnlyKeys(value.document, ["imageUrl", "imageWidth", "imageHeight", "boxes", "groups"]) || typeof value.document.imageUrl !== "string" || !isNullableNumber(value.document.imageWidth) || !isNullableNumber(value.document.imageHeight) || !Array.isArray(value.document.boxes) || !value.document.boxes.every(isBox) || !Array.isArray(value.document.groups) || !value.document.groups.every(isGroup)) return null;
  return value as AnnotationTargetPageResponse;
}

function isBox(value: unknown): value is AnnotationBox {
  return isRecord(value) && hasOnlyKeys(value, ["boxId", "xyxyNormalized", "categoryIds", "confidence", "text"])
    && typeof value.boxId === "string"
    && Array.isArray(value.xyxyNormalized) && value.xyxyNormalized.length === 4 && value.xyxyNormalized.every((part) => typeof part === "number" && Number.isFinite(part))
    && Array.isArray(value.categoryIds) && value.categoryIds.every((id) => typeof id === "string")
    && typeof value.confidence === "number" && Number.isFinite(value.confidence)
    && (value.text === null || typeof value.text === "string");
}

function isGroup(value: unknown): value is AnnotationGraphGroup {
  return isRecord(value) && hasOnlyKeys(value, ["groupId", "groupTypeIds", "members"])
    && typeof value.groupId === "string"
    && Array.isArray(value.groupTypeIds) && value.groupTypeIds.every((id) => typeof id === "string")
    && Array.isArray(value.members) && value.members.every(isMember);
}

function isMember(value: unknown): value is AnnotationGraphGroupMember {
  if (!isRecord(value) || typeof value.memberId !== "string" || !Number.isInteger(value.memberOrder)) return false;
  return value.memberType === "box"
    ? hasOnlyKeys(value, ["memberId", "memberType", "memberBoxId", "memberOrder"]) && typeof value.memberBoxId === "string"
    : value.memberType === "group" && hasOnlyKeys(value, ["memberId", "memberType", "memberGroupId", "memberOrder"]) && typeof value.memberGroupId === "string";
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isFinite(value));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).length === keys.length && Object.keys(value).every((key) => keys.includes(key));
}
