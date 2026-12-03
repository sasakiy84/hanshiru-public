// VLM入力の構造を検証し、グラフ正規化へ渡せるrequestを作る。
import { hasOnlyKeys, isAnnotationBox, isAnnotationGraphEdge, isAnnotationGroup, isRecord } from "./annotation-payload";
import type { VlmGraphTypeCandidateRequest } from "../types/domain";

type ParseResult = { ok: true; request: VlmGraphTypeCandidateRequest }
  | { ok: false; code: "invalid_payload" | "invalid_annotations" | "invalid_image_size" };

export function parseVlmGraphTypeCandidateRequest(value: unknown): ParseResult {
  if (!isRecord(value)) return { ok: false, code: "invalid_payload" };
  const target = parseTarget(value.target);
  if (target === null) return { ok: false, code: "invalid_annotations" };
  if (target.kind === "crossPageRelation") {
    if (!hasOnlyKeys(value, ["target", "stateVersion"]) || typeof value.stateVersion !== "number" || !Number.isInteger(value.stateVersion) || value.stateVersion < 0) return { ok: false, code: "invalid_annotations" };
    return { ok: true, request: { target, stateVersion: value.stateVersion } };
  }
  if (typeof value.imageWidth !== "number" || !Number.isInteger(value.imageWidth) || value.imageWidth <= 0
    || typeof value.imageHeight !== "number" || !Number.isInteger(value.imageHeight) || value.imageHeight <= 0) return { ok: false, code: "invalid_image_size" };
  if (!hasOnlyKeys(value, ["target", "imageWidth", "imageHeight", "boxes", "groups", "edges"])
    || !Array.isArray(value.boxes) || !value.boxes.every(isAnnotationBox)
    || !value.boxes.every((box) => box.xyxyNormalized.every((coordinate) => coordinate >= 0 && coordinate <= 1))
    || !Array.isArray(value.groups) || !value.groups.every(isAnnotationGroup)
    || !Array.isArray(value.edges) || !value.edges.every(isAnnotationGraphEdge)) return { ok: false, code: "invalid_annotations" };
  return { ok: true, request: { target, imageWidth: value.imageWidth, imageHeight: value.imageHeight, boxes: value.boxes, groups: value.groups, edges: value.edges } };
}

function parseTarget(value: unknown): VlmGraphTypeCandidateRequest["target"] | null {
  if (!isRecord(value)) return null;
  if (value.kind === "edge" && hasOnlyKeys(value, ["kind", "edgeId"]) && typeof value.edgeId === "string" && value.edgeId.trim() !== "") return { kind: "edge", edgeId: value.edgeId };
  if (value.kind === "group" && hasOnlyKeys(value, ["kind", "groupId"]) && typeof value.groupId === "string" && value.groupId.trim() !== "") return { kind: "group", groupId: value.groupId };
  if (value.kind === "crossPageRelation" && hasOnlyKeys(value, ["kind", "relationId"]) && typeof value.relationId === "string" && value.relationId.trim() !== "") return { kind: "crossPageRelation", relationId: value.relationId };
  return null;
}
