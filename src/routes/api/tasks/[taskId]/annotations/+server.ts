import { isHttpError, json, type RequestHandler } from "@sveltejs/kit";
import { toTaskAnnotationExportPayload } from "$lib/server/annotation-export";
import { retrieveTaskAnnotationExport } from "$lib/server/repositories/tasks";
import type { ErrorResponse } from "$lib/types/domain";

const noStore = { "cache-control": "private, no-store" };

export const GET: RequestHandler = ({ locals, params, url }) => {
  const user = locals.currentUser;
  if (user === null) {
    return json({ error: { code: "unauthenticated", reason: locals.messages.signInRequired } } satisfies ErrorResponse, { status: 401, headers: noStore });
  }
  if (params.taskId === undefined) {
    return json({ error: { code: "invalid_route", reason: locals.messages.invalidRoute } } satisfies ErrorResponse, { status: 400, headers: noStore });
  }

  try {
    const exportTask = retrieveTaskAnnotationExport(params.taskId, user);
    const payload = toTaskAnnotationExportPayload(exportTask);
    const filename = `annotations-${exportTask.task.id.replace(/[^a-zA-Z0-9_-]/g, "_")}.json`;
    const disposition = url.searchParams.get("download") === "1" ? "attachment" : "inline";
    return new Response(`${JSON.stringify(payload, null, 2)}\n`, {
      headers: {
        ...noStore,
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `${disposition}; filename="${filename}"`,
        "x-content-type-options": "nosniff",
      },
    });
  } catch (caught) {
    if (isHttpError(caught, 403)) {
      return json({ error: { code: "forbidden", reason: locals.messages.forbidden } } satisfies ErrorResponse, { status: 403, headers: noStore });
    }
    if (isHttpError(caught, 404)) {
      return json({ error: { code: "not_found", reason: caught.body.message } } satisfies ErrorResponse, { status: 404, headers: noStore });
    }
    throw caught;
  }
};
