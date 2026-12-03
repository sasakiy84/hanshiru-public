import { isHttpError, json, type RequestHandler } from "@sveltejs/kit";
import { isConsiderationUpdate } from "$lib/annotation/considerations";
import { ConsiderationConflictError, updateBoxConsideration } from "$lib/server/repositories/considerations";
import type { ErrorResponse } from "$lib/types/domain";

export const PUT: RequestHandler = async ({ request, locals, params }) => {
  if (locals.currentUser === null) return json({ error: { code: "unauthenticated", reason: locals.messages.signInRequired } } satisfies ErrorResponse, { status: 401 });
  if (!params.taskId || !params.taskPageId || !params.boxId) return json({ error: { code: "invalid_route", reason: locals.messages.invalidRoute } } satisfies ErrorResponse, { status: 400 });
  let payload: unknown;
  try { payload = await request.json(); }
  catch { return json({ error: { code: "malformed_json", reason: locals.messages.invalidPayload } } satisfies ErrorResponse, { status: 400 }); }
  if (!isConsiderationUpdate(payload)) return json({ error: { code: "invalid_consideration", reason: locals.messages.invalidConsideration } } satisfies ErrorResponse, { status: 400 });
  try {
    const consideration = updateBoxConsideration(params.taskId, params.taskPageId, params.boxId, locals.currentUser, payload);
    locals.activityEvent = { actor: locals.currentUser, eventCode: "annotation.consideration.updated" };
    return json({ consideration }, { headers: { "cache-control": "no-store" } });
  } catch (caught) {
    if (caught instanceof ConsiderationConflictError) return json({ error: { code: "consideration_conflict", reason: locals.messages.considerationConflict } } satisfies ErrorResponse, { status: 409 });
    if (isHttpError(caught)) {
      const status = caught.status === 403 ? 403 : caught.status === 404 ? 404 : 400;
      return json({ error: { code: status === 403 ? "forbidden" : status === 404 ? "not_found" : "invalid_consideration", reason: status === 403 ? locals.messages.forbidden : status === 404 ? locals.messages.considerationBoxMissing : locals.messages.invalidConsideration } } satisfies ErrorResponse, { status });
    }
    throw caught;
  }
};
