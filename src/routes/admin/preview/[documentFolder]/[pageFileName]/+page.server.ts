import { redirect } from "@sveltejs/kit";
import { projectSamePageRelations } from "$lib/annotation/relation-conversion";
import { requireAdmin } from "$lib/server/auth";
import { readFormString, readTrimmedFormString, requiredActionFailure } from "$lib/server/form-actions";
import { buildImageUrl, createReviewComment, listAdminPreviewOptions, listCategories, listCommentsForTaskPage, listGroupTypeCompositeColors, listGroupTypes, listRelationTypeCompositeColors, listRelationTypes, listTaskPages, retrieveDocumentPageByFolderAndFile, retrieveGroupTypeColorDefaults, retrieveImportSnapshotById, retrieveRelationTypeColorDefaults, retrieveTaskEditorState, returnTaskToProgress } from "$lib/server/repositories";
import type { Actions, PageServerLoad } from "./$types";
import type { AdminPreviewOption, AnnotationDocument, AnnotationRelation, AnnotationRemoteNodeSummary, AnnotationTaskPage, WorkflowStatus } from "$lib/types/domain";

export const load: PageServerLoad = async ({ locals, params, url }) => {
  const user = requireAdmin(locals.currentUser);
  const page = retrieveDocumentPageByFolderAndFile(params.documentFolder, params.pageFileName);
  const options = page === null ? [] : listAdminPreviewOptions(page.id, user);
  const selectedOption = resolveSelectedPreviewOption(options, url);
  let selectedTaskPage: { taskId: string; taskPageId: string; workflowStatus: WorkflowStatus } | null = null;
  let comments: ReturnType<typeof listCommentsForTaskPage> = [];
  let relations: AnnotationRelation[] = [];
  let remoteNodeSummaries: AnnotationRemoteNodeSummary[] = [];
  let taskPages: AnnotationTaskPage[] = [];
  let documentState: AnnotationDocument = emptyDocument(params.documentFolder, params.pageFileName, page?.width ?? null, page?.height ?? null);

  if (selectedOption?.kind === "import_snapshot") documentState = retrieveImportSnapshotById(selectedOption.importSnapshotId).document;
  if (selectedOption?.kind === "task_page_state") {
    const state = retrieveTaskEditorState(selectedOption.taskId, selectedOption.taskPageId, user);
    documentState = { ...documentState, boxes: state.page.boxes, groups: state.page.groups, edges: projectSamePageRelations(selectedOption.taskPageId, state.relations) };
    relations = state.relations;
    remoteNodeSummaries = state.remoteNodeSummaries;
    taskPages = listTaskPages(selectedOption.taskId, user);
    selectedTaskPage = { taskId: selectedOption.taskId, taskPageId: selectedOption.taskPageId, workflowStatus: selectedOption.workflowStatus };
    comments = listCommentsForTaskPage(selectedOption.taskId, selectedOption.taskPageId);
  }

  return { documentState, relations, remoteNodeSummaries, taskPages, categories: listCategories(), relationTypes: listRelationTypes(), groupTypes: listGroupTypes(), relationTypeCompositeColors: listRelationTypeCompositeColors(), groupTypeCompositeColors: listGroupTypeCompositeColors(), relationTypeColorDefaults: retrieveRelationTypeColorDefaults(), groupTypeColorDefaults: retrieveGroupTypeColorDefaults(), options, selectedTarget: toPreviewTargetValue(selectedOption), selectedTaskPage, comments };
};

export const actions: Actions = {
  comment: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await request.formData();
    const taskId = readFormString(form, "taskId");
    const taskPageId = readFormString(form, "taskPageId");
    const body = readTrimmedFormString(form, "body");
    if (taskId === "" || taskPageId === "" || body === "") return requiredActionFailure(locals.messages.required);
    createReviewComment({ taskId, taskPageId, body }, user);
    throw redirect(303, `?target=${encodeURIComponent(`task-page:${taskPageId}`)}`);
  },
  returnToEdit: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await request.formData();
    const taskId = readFormString(form, "taskId");
    const taskPageId = readFormString(form, "taskPageId");
    const body = readTrimmedFormString(form, "body");
    if (taskId === "" || taskPageId === "" || body === "") return requiredActionFailure(locals.messages.required);
    returnTaskToProgress({ taskId, taskPageId, body }, user);
    throw redirect(303, `/annotate/${taskId}/${taskPageId}`);
  }
};

function resolveSelectedPreviewOption(options: AdminPreviewOption[], url: URL): AdminPreviewOption | null {
  const target = url.searchParams.get("target");
  if (target !== null && target !== "") return options.find((option) => toPreviewTargetValue(option) === target) ?? null;
  const mode = url.searchParams.get("mode");
  const id = url.searchParams.get("id");
  if (mode === "import" && id !== null) return options.find((option) => option.kind === "import_snapshot" && option.importSnapshotId === id) ?? null;
  if (mode === "task-page" && id !== null) return options.find((option) => option.kind === "task_page_state" && option.taskPageId === id) ?? null;
  return null;
}

function toPreviewTargetValue(option: AdminPreviewOption | null): string {
  if (option === null) return "";
  return option.kind === "import_snapshot" ? `import:${option.importSnapshotId}` : `task-page:${option.taskPageId}`;
}

function emptyDocument(documentFolder: string, pageFileName: string, imageWidth: number | null, imageHeight: number | null): AnnotationDocument {
  return { documentFolder, pageFileName, imageUrl: buildImageUrl(documentFolder, pageFileName), imageWidth, imageHeight, boxes: [], groups: [], edges: [] };
}
