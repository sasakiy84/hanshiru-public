import { resolve } from "$app/paths";
import { error, isHttpError, redirect } from "@sveltejs/kit";
import { projectSamePageRelations } from "$lib/annotation/relation-conversion";
import { requireAdmin } from "$lib/server/auth";
import { readFormString, readTrimmedFormString, requiredActionFailure } from "$lib/server/form-actions";
import { categoriesWithCandidateLabels, buildImageUrl, createReviewComment, listAdminPreviewOptions, listCategories, listCommentsForTaskPage, listGroupTypeCompositeColors, listGroupTypes, listRelationTypeCompositeColors, listRelationTypes, listTaskPages, retrieveDocumentPageByFolderAndFile, retrieveGroupTypeColorDefaults, readImportCandidateForPage, retrieveRelationTypeColorDefaults, retrieveTaskEditorState, returnTaskToProgress } from "$lib/server/repositories";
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

  let candidateMessage: string | null = null;
  if (selectedOption?.kind === "import_candidate" && page !== null) {
    try {
      const candidate = readImportCandidateForPage(selectedOption.importSourceId, page.id);
      if (candidate === null) candidateMessage = locals.messages.importSnapshotMissing;
      else documentState = candidate.document;
    } catch (caught) {
      if (!isHttpError(caught)) throw caught;
      candidateMessage = locals.messages.invalidImportPayload;
    }
  }
  if (selectedOption?.kind === "task_page_state") {
    const state = retrieveTaskEditorState(selectedOption.taskId, selectedOption.taskPageId, user);
    documentState = { ...documentState, boxes: state.page.boxes, groups: state.page.groups, edges: projectSamePageRelations(selectedOption.taskPageId, state.relations) };
    relations = state.relations;
    remoteNodeSummaries = state.remoteNodeSummaries;
    taskPages = listTaskPages(selectedOption.taskId, user);
    selectedTaskPage = { taskId: selectedOption.taskId, taskPageId: selectedOption.taskPageId, workflowStatus: selectedOption.workflowStatus };
    comments = listCommentsForTaskPage(selectedOption.taskId, selectedOption.taskPageId);
  }

  return { candidateMessage, documentState, relations, remoteNodeSummaries, taskPages, categories: categoriesWithCandidateLabels(listCategories(), documentState), relationTypes: listRelationTypes(), groupTypes: listGroupTypes(), relationTypeCompositeColors: listRelationTypeCompositeColors(), groupTypeCompositeColors: listGroupTypeCompositeColors(), relationTypeColorDefaults: retrieveRelationTypeColorDefaults(), groupTypeColorDefaults: retrieveGroupTypeColorDefaults(), options, selectedTarget: toPreviewTargetValue(selectedOption), selectedTaskPage, comments };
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
    throw redirect(303, resolve("/annotate/[taskId]/[taskPageId]", { taskId, taskPageId }));
  }
};

function resolveSelectedPreviewOption(options: AdminPreviewOption[], url: URL): AdminPreviewOption | null {
  if ([...url.searchParams.keys()].some((key) => key !== "target")) throw error(400, { message: "Preview accepts only the target parameter." });
  const target = url.searchParams.get("target") ?? "";
  if (target === "") return null;
  const option = options.find((option) => toPreviewTargetValue(option) === target);
  if (option === undefined) throw error(400, { message: "Preview target is invalid." });
  return option;
}

function toPreviewTargetValue(option: AdminPreviewOption | null): string {
  if (option === null) return "";
  return option.kind === "import_candidate" ? `import-source:${option.importSourceId}` : `task-page:${option.taskPageId}`;
}

function emptyDocument(documentFolder: string, pageFileName: string, imageWidth: number | null, imageHeight: number | null): AnnotationDocument {
  return { documentFolder, pageFileName, imageUrl: buildImageUrl(documentFolder, pageFileName), imageWidth, imageHeight, boxes: [], groups: [], edges: [] };
}
