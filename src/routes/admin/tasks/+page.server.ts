import { requireAdmin } from "$lib/server/auth";
import { getDatabase } from "$lib/server/db";
import { readFormInteger, readFormString, readTrimmedFormString, requiredActionFailure } from "$lib/server/form-actions";
import { blockTask, createAnnotationTask, listAdminTaskSummaries, listDocuments, reviewTask, returnTaskToProgress, unblockTask, updateTaskAssignee } from "$lib/server/repositories";
import type { Actions, PageServerLoad } from "./$types";
import type { WorkflowStatus } from "$lib/types/domain";

const workflowStatuses: WorkflowStatus[] = ["pending", "in_progress", "submitted", "reviewed", "blocked"];

export const load: PageServerLoad = async ({ locals, url }) => {
  const user = requireAdmin(locals.currentUser);
  const filters = {
    workflowStatus: readWorkflowStatus(url.searchParams.get("workflowStatus")),
    assigneeUserId: readSelectFilter(url.searchParams.get("assigneeUserId")),
    documentId: readSelectFilter(url.searchParams.get("documentId")),
    query: url.searchParams.get("q")?.trim() ?? ""
  };
  const annotators = getDatabase().query<{ id: string; display_name: string }, []>("SELECT id, display_name FROM users ORDER BY display_name").all();
  return { tasks: listAdminTaskSummaries(filters, user), documents: listDocuments(), annotators, filters, workflowStatuses };
};

export const actions: Actions = {
  create: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await request.formData();
    const documentId = readFormString(form, "documentId");
    const assigneeUserId = readFormString(form, "assigneeUserId");
    const startPage = readFormInteger(form, "startPage", 1);
    const endPage = readFormInteger(form, "endPage", 1);
    const dueAt = readTrimmedFormString(form, "dueAt");
    if (documentId === "" || assigneeUserId === "" || startPage === null || endPage === null || startPage > endPage) return requiredActionFailure(locals.messages.required);
    const taskId = createAnnotationTask({ documentId, assigneeUserId, startPage, endPage, dueAt: dueAt === "" ? null : dueAt, note: readFormString(form, "note") }, user);
    if (taskId === null) return requiredActionFailure(locals.messages.required);
    return { ok: true };
  },
  assign: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await request.formData();
    const taskId = readFormString(form, "taskId");
    const assigneeUserId = readFormString(form, "assigneeUserId");
    if (taskId === "" || assigneeUserId === "") return requiredActionFailure(locals.messages.required);
    updateTaskAssignee({ taskId, assigneeUserId }, user);
    return { ok: true };
  },
  review: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const taskId = await readTaskId(request, locals.messages.required);
    reviewTask(taskId, user);
    return { ok: true };
  },
  return: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await request.formData();
    const taskId = readFormString(form, "taskId");
    if (taskId === "") return requiredActionFailure(locals.messages.required);
    returnTaskToProgress({ taskId, body: readFormString(form, "body") }, user);
    return { ok: true };
  },
  block: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await request.formData();
    const taskId = readFormString(form, "taskId");
    if (taskId === "") return requiredActionFailure(locals.messages.required);
    blockTask({ taskId, body: readFormString(form, "body") }, user);
    return { ok: true };
  },
  unblock: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const taskId = await readTaskId(request, locals.messages.required);
    unblockTask(taskId, user);
    return { ok: true };
  }
};

function readWorkflowStatus(value: string | null): WorkflowStatus | "all" {
  return workflowStatuses.find((status: WorkflowStatus) => status === value) ?? "all";
}

function readSelectFilter(value: string | null): string | "all" {
  return value === null || value === "" ? "all" : value;
}

async function readTaskId(request: Request, requiredMessage: string): Promise<string> {
  // workflow action の FormData から taskId を読み、空なら共通 required failure にする。
  const form = await request.formData();
  const taskId = readFormString(form, "taskId");
  if (taskId === "") throw requiredActionFailure(requiredMessage);
  return taskId;
}
