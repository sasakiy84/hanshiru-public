import { json, type RequestHandler } from "@sveltejs/kit";
import { projectSamePageRelations } from "$lib/annotation/relation-conversion";
import { buildImageUrl, listAdminPreviewOptions, retrieveDocumentByFolder, retrieveDocumentPageByFolderAndFile, retrieveImportSnapshotById, retrieveTaskEditorState } from "$lib/server/repositories";
import type { AdminPreviewOption, AnnotationDocument, AnnotationRelation, ErrorResponse } from "$lib/types/domain";

type PreviewResponse = {
  documentState: AnnotationDocument;
  selectedTarget: string;
  selectedTask: { taskId: string; taskPageId: string } | null;
  relations: AnnotationRelation[];
};

export const POST: RequestHandler = async ({ request, locals, params }) => {
  const user = locals.currentUser;
  if (user === null) return json({ error: { code: "unauthenticated", reason: locals.messages.signInRequired } } satisfies ErrorResponse, { status: 401 });

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return json({ error: { code: "malformed_json", reason: locals.messages.invalidPayload } } satisfies ErrorResponse, { status: 400 });
  }
  const target = isRecord(payload) && typeof payload.target === "string" ? payload.target : "";
  const documentFolder = params.documentFolder;
  const pageFileName = params.pageFileName;
  if (documentFolder === undefined || pageFileName === undefined) return json({ error: { code: "invalid_route", reason: locals.messages.invalidRoute } } satisfies ErrorResponse, { status: 400 });
  const document = retrieveDocumentByFolder(documentFolder);
  const page = retrieveDocumentPageByFolderAndFile(documentFolder, pageFileName);
  if (document === null || page === null || page.documentId !== document.id) return json({ error: { code: "invalid_route", reason: locals.messages.invalidRoute } } satisfies ErrorResponse, { status: 400 });

  const selectedOption = resolveSelectedPreviewOption(listAdminPreviewOptions(page.id, user), target);
  let documentState: AnnotationDocument = { documentFolder, pageFileName, imageUrl: buildImageUrl(documentFolder, pageFileName), imageWidth: page.width, imageHeight: page.height, boxes: [], groups: [], edges: [] };
  let selectedTask: PreviewResponse["selectedTask"] = null;
  let relations: AnnotationRelation[] = [];
  if (selectedOption?.kind === "import_snapshot") documentState = retrieveImportSnapshotById(selectedOption.importSnapshotId).document;
  if (selectedOption?.kind === "task_page_state") {
    const state = retrieveTaskEditorState(selectedOption.taskId, selectedOption.taskPageId, user);
    relations = state.relations.filter((relation) => relation.source.taskPageId === selectedOption.taskPageId && relation.target.taskPageId === selectedOption.taskPageId);
    documentState = { ...documentState, boxes: state.page.boxes, groups: state.page.groups, edges: projectSamePageRelations(selectedOption.taskPageId, relations) };
    selectedTask = { taskId: selectedOption.taskId, taskPageId: selectedOption.taskPageId };
  }
  return json({ documentState, selectedTarget: toPreviewTargetValue(selectedOption), selectedTask, relations } satisfies PreviewResponse);
};

function resolveSelectedPreviewOption(options: AdminPreviewOption[], target: string): AdminPreviewOption | null {
  if (target === "") return null;
  return options.find((option) => toPreviewTargetValue(option) === target || (option.kind === "import_snapshot" && `import:${option.importSnapshotId}` === target)) ?? null;
}

function toPreviewTargetValue(option: AdminPreviewOption | null): string {
  if (option === null) return "";
  return option.kind === "import_snapshot" ? `import-source:${option.importSourceId}` : `task-page:${option.taskPageId}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
