import { isHttpError, json, type RequestHandler } from "@sveltejs/kit";
import { UnknownAnnotationCategoriesError, AnnotationStateConflictError, saveTaskPageState, retrieveEditableTaskPageForAccess, buildImageUrl, retrieveImageRootDirectory } from "$lib/server/repositories";
import { isAnnotationBox, isAnnotationGroup, isAnnotationRelation, isRecord, hasOnlyKeys } from "$lib/annotation/annotation-payload";
import { getDatabase } from "$lib/server/db";
import { readDocumentImageDimensions, DocumentImageDimensionsError } from "$lib/server/document-image-dimensions";
import type { AnnotationSaveRequest, ErrorResponse } from "$lib/types/domain";

export const POST: RequestHandler = async ({ request, locals, params, fetch }) => {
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
    const taskPage = retrieveEditableTaskPageForAccess(params.taskId, params.taskPageId, locals.currentUser);
    const dimensions = await readDocumentImageDimensions({ imageReference: buildImageUrl(taskPage.documentFolder, taskPage.fileName), imageRootDirectory: retrieveImageRootDirectory(), fetch });
    return json(saveTaskPageState(params.taskId, params.taskPageId, locals.currentUser, payload, getDatabase(), dimensions));
  } catch (caught) {
    if (caught instanceof DocumentImageDimensionsError) return json({ error: { code: caught.code, reason: caught.code === "image_too_large" ? locals.messages.imageTooLarge : locals.messages.imageUnavailable } } satisfies ErrorResponse, { status: 400 });
    if (caught instanceof UnknownAnnotationCategoriesError) return json({ error: { code: "unknown_categories", reason: locals.messages.unknownAnnotationCategories } } satisfies ErrorResponse, { status: 400 });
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
