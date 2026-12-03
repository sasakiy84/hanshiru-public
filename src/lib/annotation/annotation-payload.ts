// 保存とVLM入力で共有するannotation payloadの構造検証。
import type { AnnotationBox, AnnotationGraphGroup, AnnotationGraphGroupMember, AnnotationGraphNode, AnnotationGraphEdge, AnnotationNodeRef, AnnotationRelation } from "../types/domain";

export function isAnnotationBox(value: unknown): value is AnnotationBox {
  if (!isRecord(value) || !hasOnlyKeys(value, ["boxId", "xyxyNormalized", "categoryIds", "confidence", "text"])) return false;
  return typeof value.boxId === "string" && value.boxId.trim() !== ""
    && Array.isArray(value.xyxyNormalized) && value.xyxyNormalized.length === 4 && value.xyxyNormalized.every((coordinate) => typeof coordinate === "number" && Number.isFinite(coordinate))
    && Array.isArray(value.categoryIds) && value.categoryIds.every((id) => typeof id === "string")
    && typeof value.confidence === "number" && Number.isFinite(value.confidence)
    && (value.text === null || typeof value.text === "string");
}

export function isAnnotationGroup(value: unknown): value is AnnotationGraphGroup {
  return isRecord(value) && hasOnlyKeys(value, ["groupId", "groupTypeIds", "members"])
    && typeof value.groupId === "string" && value.groupId.trim() !== ""
    && Array.isArray(value.groupTypeIds) && value.groupTypeIds.every((id) => typeof id === "string")
    && Array.isArray(value.members) && value.members.every(isGroupMember);
}

function isGroupMember(value: unknown): value is AnnotationGraphGroupMember {
  if (!isRecord(value) || typeof value.memberId !== "string" || !Number.isInteger(value.memberOrder) || Number(value.memberOrder) < 0) return false;
  return value.memberType === "box"
    ? hasOnlyKeys(value, ["memberId", "memberType", "memberBoxId", "memberOrder"]) && typeof value.memberBoxId === "string"
    : value.memberType === "group" && hasOnlyKeys(value, ["memberId", "memberType", "memberGroupId", "memberOrder"]) && typeof value.memberGroupId === "string";
}

export function isAnnotationRelation(value: unknown): value is AnnotationRelation {
  return isRecord(value) && hasOnlyKeys(value, ["relationId", "relationTypeIds", "source", "target"])
    && typeof value.relationId === "string" && value.relationId.trim() !== ""
    && Array.isArray(value.relationTypeIds) && value.relationTypeIds.every((id) => typeof id === "string")
    && isNodeRef(value.source) && isNodeRef(value.target);
}

function isNodeRef(value: unknown): value is AnnotationNodeRef {
  return isRecord(value) && hasOnlyKeys(value, ["taskPageId", "nodeType", "nodeId"])
    && typeof value.taskPageId === "string" && value.taskPageId.trim() !== ""
    && (value.nodeType === "box" || value.nodeType === "group")
    && typeof value.nodeId === "string" && value.nodeId.trim() !== "";
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function hasOnlyKeys(value: Record<string, unknown>, allowed: string[]): boolean {
  const keys = Object.keys(value);
  return keys.length === allowed.length && keys.every((key) => allowed.includes(key));
}

export function isAnnotationGraphEdge(value: unknown): value is AnnotationGraphEdge {
  return isRecord(value) && hasOnlyKeys(value, ["edgeId", "relationTypeIds", "source", "target"])
    && typeof value.edgeId === "string" && value.edgeId.trim() !== ""
    && Array.isArray(value.relationTypeIds) && value.relationTypeIds.every((id) => typeof id === "string")
    && isGraphNode(value.source) && isGraphNode(value.target);
}

function isGraphNode(value: unknown): value is AnnotationGraphNode {
  if (!isRecord(value)) return false;
  return value.nodeType === "box"
    ? hasOnlyKeys(value, ["nodeType", "boxId"]) && typeof value.boxId === "string" && value.boxId.trim() !== ""
    : value.nodeType === "group" && hasOnlyKeys(value, ["nodeType", "groupId"]) && typeof value.groupId === "string" && value.groupId.trim() !== "";
}
