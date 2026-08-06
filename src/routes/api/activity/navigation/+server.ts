import { json, type RequestHandler } from "@sveltejs/kit";
import { resolve } from "$app/paths";
import { isValidActivityPath, recordActivityLog } from "$lib/server/repositories/activity-logs";
import type { ErrorResponse } from "$lib/types/domain";

export const POST: RequestHandler = async ({ request, locals }) => {
  if (locals.currentUser === null) {
    return json({ error: { code: "unauthenticated", reason: locals.messages.signInRequired } } satisfies ErrorResponse, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return json({ error: { code: "malformed_json", reason: locals.messages.invalidPayload } } satisfies ErrorResponse, { status: 400 });
  }
  const fromPath = readNavigationSourcePath(payload);
  if (fromPath === undefined) {
    return json({ error: { code: "invalid_navigation", reason: locals.messages.invalidPayload } } satisfies ErrorResponse, { status: 400 });
  }
  const toPath = readSameOriginRefererPath(request);
  if (toPath === null || !isValidActivityPath(toPath)) {
    return json({ error: { code: "invalid_navigation", reason: locals.messages.invalidPayload } } satisfies ErrorResponse, { status: 400 });
  }
  if (fromPath === toPath || toPath === resolve("/admin/activity-logs")) return new Response(null, { status: 204 });

  try {
    recordActivityLog(locals.currentUser, {
      eventCode: "page.navigated",
      httpMethod: null,
      routeId: null,
      path: toPath,
      sourcePath: fromPath
    });
  } catch {
    return json({ error: { code: "activity_log_failed", reason: locals.messages.activityLogFailed } } satisfies ErrorResponse, { status: 500 });
  }
  return new Response(null, { status: 204 });
};

function readNavigationSourcePath(payload: unknown): string | null | undefined {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return undefined;
  const record = payload as Record<string, unknown>;
  if (Object.keys(record).length !== 1 || !("fromPath" in record)) return undefined;
  if (record.fromPath === null) return null;
  return typeof record.fromPath === "string" && isValidActivityPath(record.fromPath) ? record.fromPath : undefined;
}

function readSameOriginRefererPath(request: Request): string | null {
  const referer = request.headers.get("referer");
  if (referer === null) return null;
  try {
    const requestUrl = new URL(request.url);
    const refererUrl = new URL(referer);
    return refererUrl.origin === requestUrl.origin ? refererUrl.pathname : null;
  } catch {
    return null;
  }
}
