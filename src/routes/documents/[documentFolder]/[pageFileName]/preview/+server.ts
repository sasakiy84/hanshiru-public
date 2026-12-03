import { isHttpError, json, type RequestHandler } from "@sveltejs/kit";
import { projectSamePageRelations } from "$lib/annotation/relation-conversion";
import { buildImageUrl, listAdminPreviewOptions, retrieveDocumentByFolder, retrieveDocumentPageByFolderAndFile, readImportCandidateForPage, retrieveImportSource, retrieveTaskEditorState } from "$lib/server/repositories";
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
  if (!isRecord(payload) || Object.keys(payload).length !== 1 || typeof payload.target !== "string") return json({ error: { code: "invalid_preview_target", reason: locals.messages.invalidPayload } } satisfies ErrorResponse, { status: 400 });
  const target = payload.target;
  const documentFolder = params.documentFolder;
  const pageFileName = params.pageFileName;
  if (documentFolder === undefined || pageFileName === undefined) return json({ error: { code: "invalid_route", reason: locals.messages.invalidRoute } } satisfies ErrorResponse, { status: 400 });
  const document = retrieveDocumentByFolder(documentFolder);
  const page = retrieveDocumentPageByFolderAndFile(documentFolder, pageFileName);
  if (document === null || page === null || page.documentId !== document.id) return json({ error: { code: "invalid_route", reason: locals.messages.invalidRoute } } satisfies ErrorResponse, { status: 400 });

  const selectedOption = resolveSelectedPreviewOption(listAdminPreviewOptions(page.id, user), target);
  if (target !== "" && selectedOption === null) return json({ error: { code: "invalid_preview_target", reason: locals.messages.invalidPayload } } satisfies ErrorResponse, { status: 400 });
  let documentState: AnnotationDocument = { documentFolder, pageFileName, imageUrl: buildImageUrl(documentFolder, pageFileName), imageWidth: page.width, imageHeight: page.height, boxes: [], groups: [], edges: [] };
  let selectedTask: PreviewResponse["selectedTask"] = null;
  let relations: AnnotationRelation[] = [];
  if (selectedOption?.kind === "import_candidate") {
    try {
      const candidate = readImportCandidateForPage(selectedOption.importSourceId, page.id);
      if (candidate === null) return json({ error: { code: "candidate_missing", reason: locals.messages.importSnapshotMissing } }, { status: 404 });
      documentState = candidate.document;
    } catch (caught) {
      if (!isHttpError(caught)) throw caught;
      return json({ error: { code: "invalid_candidate", reason: locals.messages.invalidImportPayload } }, { status: 400 });
    }
  }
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
  if (target.startsWith("import-source:")) {
    const source = retrieveImportSource(target.slice("import-source:".length));
    return source === null ? null : { kind: "import_candidate", label: source.name, importSourceId: source.id };
  }
  return options.find((option) => toPreviewTargetValue(option) === target) ?? null;
}

function toPreviewTargetValue(option: AdminPreviewOption | null): string {
  if (option === null) return "";
  return option.kind === "import_candidate" ? `import-source:${option.importSourceId}` : `task-page:${option.taskPageId}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
