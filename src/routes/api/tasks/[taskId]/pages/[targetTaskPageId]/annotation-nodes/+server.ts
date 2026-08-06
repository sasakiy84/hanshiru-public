import { isHttpError, json, type RequestHandler } from "@sveltejs/kit";
import { buildImageUrl, retrieveTargetTaskPageState } from "$lib/server/repositories";
import type { AnnotationTargetPageResponse, ErrorResponse } from "$lib/types/domain";

export const GET: RequestHandler = ({ locals, params }) => {
  if (locals.currentUser === null) {
    return json({ error: { code: "unauthenticated", reason: locals.messages.signInRequired } } satisfies ErrorResponse, { status: 401 });
  }
  if (params.taskId === undefined || params.targetTaskPageId === undefined) {
    return json({ error: { code: "invalid_route", reason: locals.messages.invalidRoute } } satisfies ErrorResponse, { status: 400 });
  }
  try {
    const result = retrieveTargetTaskPageState(params.taskId, params.targetTaskPageId, locals.currentUser);
    return json({
      stateVersion: result.stateVersion,
      taskPage: { id: result.taskPage.id, fileName: result.taskPage.fileName, taskPageOrder: result.taskPage.taskPageOrder },
      document: {
        imageUrl: buildImageUrl(result.taskPage.documentFolder, result.taskPage.fileName),
        imageWidth: result.imageWidth,
        imageHeight: result.imageHeight,
        boxes: result.page.boxes,
        groups: result.page.groups
      }
    } satisfies AnnotationTargetPageResponse);
  } catch (caught) {
    if (isHttpError(caught)) {
      const status = caught.status === 403 ? 403 : 404;
      return json({ error: { code: status === 403 ? "forbidden" : "not_found", reason: status === 403 ? locals.messages.forbidden : caught.body.message } } satisfies ErrorResponse, { status });
    }
    throw caught;
  }
};
