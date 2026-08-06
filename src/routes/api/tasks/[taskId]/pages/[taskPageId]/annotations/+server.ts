import { isHttpError, json, type RequestHandler } from "@sveltejs/kit";
import { AnnotationStateConflictError, saveTaskPageState } from "$lib/server/repositories";
import type { AnnotationBox, AnnotationGraphGroup, AnnotationGraphGroupMember, AnnotationNodeRef, AnnotationRelation, AnnotationSaveRequest, ErrorResponse } from "$lib/types/domain";

export const POST: RequestHandler = async ({ request, locals, params }) => {
  if (locals.currentUser === null) {
    return json({ error: { code: "unauthenticated", reason: locals.messages.signInRequired } } satisfies ErrorResponse, { status: 401 });
  }
  if (params.taskId === undefined || params.taskPageId === undefined) {
    return json({ error: { code: "invalid_route", reason: locals.messages.invalidRoute } } satisfies ErrorResponse, { status: 400 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return json({ error: { code: "malformed_json", reason: locals.messages.invalidPayload } } satisfies ErrorResponse, { status: 400 });
  }
  if (!isRecord(payload) || payload.contractVersion !== 2) {
    return json({ error: { code: "client_upgrade_required", reason: locals.messages.clientUpgradeRequired } } satisfies ErrorResponse, { status: 400 });
  }
  if (!isAnnotationSaveRequest(payload)) {
    return json({ error: { code: "invalid_annotations", reason: locals.messages.invalidAnnotations } } satisfies ErrorResponse, { status: 400 });
  }

  try {
    return json(saveTaskPageState(params.taskId, params.taskPageId, locals.currentUser, payload));
  } catch (caught) {
    if (caught instanceof AnnotationStateConflictError) {
      return json({
        error: { code: "annotation_state_conflict", reason: locals.messages.conflict },
        currentStateVersion: caught.currentStateVersion
      } satisfies ErrorResponse & { currentStateVersion: number }, { status: 409 });
    }
    if (isHttpError(caught)) {
      const status = caught.status === 403 ? 403 : caught.status === 404 ? 404 : 400;
      const code = status === 403 ? "forbidden" : status === 404 ? "not_found" : "invalid_annotations";
      const reason = status === 403 ? locals.messages.forbidden : status === 404 ? caught.body.message : locals.messages.invalidAnnotations;
      return json({ error: { code, reason } } satisfies ErrorResponse, { status });
    }
    throw caught;
  }
};

function isAnnotationSaveRequest(value: Record<string, unknown>): value is AnnotationSaveRequest {
  return hasOnlyKeys(value, ["contractVersion", "baseStateVersion", "baseScopeFingerprint", "boxes", "groups", "relations"])
    && value.contractVersion === 2
    && Number.isInteger(value.baseStateVersion) && Number(value.baseStateVersion) >= 0
    && typeof value.baseScopeFingerprint === "string" && /^[0-9a-f]{64}$/.test(value.baseScopeFingerprint)
    && Array.isArray(value.boxes) && value.boxes.every(isAnnotationBox)
    && Array.isArray(value.groups) && value.groups.every(isAnnotationGroup)
    && Array.isArray(value.relations) && value.relations.every(isAnnotationRelation);
}

function isAnnotationBox(value: unknown): value is AnnotationBox {
  if (!isRecord(value) || !hasOnlyKeys(value, ["boxId", "xyxyNormalized", "categoryIds", "confidence", "text"])) return false;
  return typeof value.boxId === "string" && value.boxId.trim() !== ""
    && Array.isArray(value.xyxyNormalized) && value.xyxyNormalized.length === 4 && value.xyxyNormalized.every((coordinate) => typeof coordinate === "number" && Number.isFinite(coordinate))
    && Array.isArray(value.categoryIds) && value.categoryIds.every((id) => typeof id === "string")
    && typeof value.confidence === "number" && Number.isFinite(value.confidence)
    && (value.text === null || typeof value.text === "string");
}

function isAnnotationGroup(value: unknown): value is AnnotationGraphGroup {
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

function isAnnotationRelation(value: unknown): value is AnnotationRelation {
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: string[]): boolean {
  const keys = Object.keys(value);
  return keys.length === allowed.length && keys.every((key) => allowed.includes(key));
}
