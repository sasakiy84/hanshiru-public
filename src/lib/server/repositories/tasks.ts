// 注釈タスク、current state の一覧、レビュー状態遷移を扱う repository。
import { listImportSourcesForPage } from "./imports";
import { error } from "@sveltejs/kit";
import type { Database } from "bun:sqlite";
import { getDatabase } from "$lib/server/db";
import { insertTaskWithPages } from "$lib/server/repositories/task-sql";
import { retrieveCurrentTaskPageState, retrieveTaskRelations } from "$lib/server/repositories/task-state";
import type { AdminPreviewOption, AnnotationPageState, AnnotationRelation, AnnotationTask, AnnotationTaskPage, CurrentUser, UserRole, WorkflowStatus } from "$lib/types/domain";

type TaskRow = { id: string; document_id: string; document_title: string; assignee_user_id: string; assignee_display_name: string; workflow_status: WorkflowStatus; blocked_from_status: "pending" | "in_progress" | null; due_at: string | null; note: string; last_saved_at: string | null; submitted_at: string | null; reviewed_at: string | null };
type AdminTaskSummaryRow = TaskRow & { total_page_count: number; saved_page_count: number };
type TaskPageRow = { id: string; document_folder: string; task_id: string; document_page_id: string; file_name: string; task_page_order: number; last_saved_at: string | null };
export type AdminTaskFilters = { workflowStatus: WorkflowStatus | "all"; assigneeUserId: string | "all"; documentId: string | "all"; query: string };
export type AdminTaskSummary = AnnotationTask & { totalPageCount: number; savedPageCount: number };
export type CreateAnnotationTaskInput = { documentId: string; assigneeUserId: string; startPage: number; endPage: number; dueAt: string | null; note: string };
export type AnnotationExportTask = {
  task: AnnotationTask & { createdAt: string; updatedAt: string };
  document: { id: string; folderName: string; title: string; creator: string; repository: string; collectionName: string; documentType: string; pageCount: number };
  assignee: { id: string; displayName: string; role: UserRole };
  reviewer: { id: string; displayName: string } | null;
  stateVersion: number;
  relations: AnnotationRelation[];
  pages: Array<{ taskPage: AnnotationTaskPage; state: AnnotationPageState; imageWidth: number | null; imageHeight: number | null }>;
};
export type AnnotationTaskPageTargetSummary = {
  taskPage: AnnotationTaskPage;
  imageWidth: number | null;
  imageHeight: number | null;
  boxCount: number;
};

export function createAnnotationTask(input: CreateAnnotationTaskInput, user: CurrentUser, db: Database = getDatabase()): string | null {
  if (user.role !== "admin") throw error(403, { message: "Only admin can create tasks." });
  if (!Number.isInteger(input.startPage) || !Number.isInteger(input.endPage) || input.startPage < 1 || input.startPage > input.endPage) return null;

  db.run("BEGIN IMMEDIATE");
  try {
    const document = db.query<{ page_count: number; actual_page_count: number }, [string]>(
      `SELECT documents.page_count,
         (SELECT COUNT(*) FROM document_pages WHERE document_pages.document_id = documents.id) AS actual_page_count
       FROM documents
       WHERE documents.id = ?`
    ).get(input.documentId);
    const assignee = db.query<{ id: string }, [string]>("SELECT id FROM users WHERE id = ?").get(input.assigneeUserId);
    const requestedPageCount = input.endPage - input.startPage + 1;
    if (document === null || assignee === null || document.page_count !== document.actual_page_count || input.endPage > document.page_count) {
      db.run("ROLLBACK");
      return null;
    }

    const pages = db.query<{ id: string }, [string, number, number]>(
      `SELECT id
       FROM document_pages
       WHERE document_id = ?
       ORDER BY page_order, file_name, id
       LIMIT ? OFFSET ?`
    ).all(input.documentId, requestedPageCount, input.startPage - 1);
    if (pages.length !== requestedPageCount) {
      db.run("ROLLBACK");
      return null;
    }

    const taskId = crypto.randomUUID();
    const now = new Date().toISOString();
    insertTaskWithPages(db, {
      id: taskId,
      documentId: input.documentId,
      assigneeUserId: input.assigneeUserId,
      workflowStatus: "pending",
      blockedFromStatus: null,
      dueAt: input.dueAt,
      note: input.note,
      lastSavedAt: null,
      submittedAt: null,
      reviewedAt: null,
      reviewedByUserId: null,
      createdAt: now,
      updatedAt: now,
      pages: pages.map((page: { id: string }) => ({
        id: crypto.randomUUID(),
        documentPageId: page.id,
        lastSavedAt: null,
        createdAt: now
      }))
    });
    db.run("COMMIT");
    return taskId;
  } catch (caught) {
    if (db.inTransaction) db.run("ROLLBACK");
    throw caught;
  }
}

export function listTasksForUser(user: CurrentUser, db: Database = getDatabase()): AnnotationTask[] {
  const sql = `SELECT annotation_tasks.*, documents.title AS document_title, users.display_name AS assignee_display_name
    FROM annotation_tasks
    JOIN documents ON documents.id = annotation_tasks.document_id
    JOIN users ON users.id = annotation_tasks.assignee_user_id
    ${user.role === "admin" ? "" : "WHERE annotation_tasks.assignee_user_id = ?"}
    ORDER BY annotation_tasks.updated_at DESC`;
  const rows = user.role === "admin" ? db.query<TaskRow, []>(sql).all() : db.query<TaskRow, [string]>(sql).all(user.id);
  return rows.map(toTask);
}

export function listAdminTaskSummaries(filters: AdminTaskFilters, user: CurrentUser, db: Database = getDatabase()): AdminTaskSummary[] {
  if (user.role !== "admin") throw error(403, { message: "Only admin can list task summaries." });
  const where: string[] = [];
  const params: string[] = [];
  if (filters.workflowStatus !== "all") {
    where.push("annotation_tasks.workflow_status = ?");
    params.push(filters.workflowStatus);
  }
  if (filters.assigneeUserId !== "all") {
    where.push("annotation_tasks.assignee_user_id = ?");
    params.push(filters.assigneeUserId);
  }
  if (filters.documentId !== "all") {
    where.push("annotation_tasks.document_id = ?");
    params.push(filters.documentId);
  }
  const query = filters.query.trim();
  if (query !== "") {
    where.push("(documents.title LIKE ? OR documents.folder_name LIKE ? OR users.display_name LIKE ? OR annotation_tasks.note LIKE ?)");
    const likeQuery = `%${query}%`;
    params.push(likeQuery, likeQuery, likeQuery, likeQuery);
  }
  const whereSql = where.length === 0 ? "" : `WHERE ${where.join(" AND ")}`;
  const rows = db.query<AdminTaskSummaryRow, string[]>(
    `SELECT annotation_tasks.*, documents.title AS document_title, users.display_name AS assignee_display_name,
       COUNT(annotation_task_pages.id) AS total_page_count,
       SUM(CASE WHEN annotation_task_pages.last_saved_at IS NULL THEN 0 ELSE 1 END) AS saved_page_count
     FROM annotation_tasks
     JOIN documents ON documents.id = annotation_tasks.document_id
     JOIN users ON users.id = annotation_tasks.assignee_user_id
     LEFT JOIN annotation_task_pages ON annotation_task_pages.task_id = annotation_tasks.id
     ${whereSql}
     GROUP BY annotation_tasks.id
     ORDER BY annotation_tasks.updated_at DESC`
  ).all(...params);
  return rows.map((row: AdminTaskSummaryRow) => ({ ...toTask(row), totalPageCount: row.total_page_count, savedPageCount: row.saved_page_count }));
}

export function listTaskPages(taskId: string, user: CurrentUser, db: Database = getDatabase()): AnnotationTaskPage[] {
  assertCanViewTask(taskId, user, db);
  return db.query<TaskPageRow, [string]>(taskPageSql("WHERE annotation_task_pages.task_id = ? ORDER BY annotation_task_pages.task_page_order")).all(taskId).map(toTaskPage);
}

export function listTaskPageTargetSummaries(
  taskId: string,
  user: CurrentUser,
  db: Database = getDatabase(),
): AnnotationTaskPageTargetSummary[] {
  assertCanViewTask(taskId, user, db);
  type SummaryRow = TaskPageRow & {
    width: number | null;
    height: number | null;
    box_count: number;
  };
  const rows = db.query<SummaryRow, [string]>(
    `SELECT annotation_task_pages.*, document_pages.file_name, document_pages.width, document_pages.height,
       documents.folder_name AS document_folder,
       (SELECT COUNT(*)
        FROM annotation_nodes
        WHERE annotation_nodes.annotation_task_page_id = annotation_task_pages.id
          AND annotation_nodes.node_type = 'box') AS box_count
     FROM annotation_task_pages
     JOIN document_pages ON document_pages.id = annotation_task_pages.document_page_id
     JOIN documents ON documents.id = document_pages.document_id
     WHERE annotation_task_pages.task_id = ?
     ORDER BY annotation_task_pages.task_page_order`,
  ).all(taskId);
  return rows.map((row) => ({
    taskPage: toTaskPage(row),
    imageWidth: row.width,
    imageHeight: row.height,
    boxCount: row.box_count,
  }));
}

export function retrieveTaskPageForAccess(taskId: string, taskPageId: string, user: CurrentUser, db: Database = getDatabase()): AnnotationTaskPage {
  assertCanViewTask(taskId, user, db);
  const row = db.query<TaskPageRow, [string, string]>(taskPageSql("WHERE annotation_task_pages.task_id = ? AND annotation_task_pages.id = ?")).get(taskId, taskPageId);
  if (row === null) throw error(404, { message: "Task page was not found." });
  return toTaskPage(row);
}

export function retrieveEditableTaskPageForAccess(taskId: string, taskPageId: string, user: CurrentUser, db: Database = getDatabase()): AnnotationTaskPage {
  const task = assertCanViewTask(taskId, user, db);
  if (task.workflowStatus !== "pending" && task.workflowStatus !== "in_progress") throw error(403, { message: "Task is not editable." });
  const row = db.query<TaskPageRow, [string, string]>(taskPageSql("WHERE annotation_task_pages.task_id = ? AND annotation_task_pages.id = ?")).get(taskId, taskPageId);
  if (row === null) throw error(404, { message: "Task page was not found." });
  return toTaskPage(row);
}

export function retrieveTaskAnnotationExport(taskId: string, user: CurrentUser, db: Database = getDatabase()): AnnotationExportTask {
  // 閲覧権限とページ間の関連を同じ読み取り時点で確定する。
  db.run("BEGIN");
  try {
    assertCanViewTask(taskId, user, db);
    const [task] = listAnnotationExportTasks(taskId, db);
    if (task === undefined) throw error(404, { message: "Task was not found." });
    db.run("COMMIT");
    return task;
  } catch (caught) {
    if (db.inTransaction) db.run("ROLLBACK");
    throw caught;
  }
}

export function listAnnotationExportTasks(taskId: string | null, db: Database): AnnotationExportTask[] {
  // 呼び出し元の read transaction でタスクごとの現在状態を組み立てる。
  const taskSql = `SELECT annotation_tasks.id AS task_id, annotation_tasks.document_id, documents.folder_name AS document_folder, documents.title AS document_title, documents.creator, documents.repository, documents.collection_name, documents.document_type, documents.page_count,
      assignee.id AS assignee_id, assignee.display_name AS assignee_display_name, assignee.role AS assignee_role, reviewer.id AS reviewer_id, reviewer.display_name AS reviewer_display_name,
      annotation_tasks.workflow_status, annotation_tasks.blocked_from_status, annotation_tasks.due_at, annotation_tasks.note, annotation_tasks.last_saved_at, annotation_tasks.submitted_at, annotation_tasks.reviewed_at, annotation_tasks.created_at, annotation_tasks.updated_at, annotation_tasks.annotation_state_version
    FROM annotation_tasks
    JOIN documents ON documents.id = annotation_tasks.document_id
    JOIN users AS assignee ON assignee.id = annotation_tasks.assignee_user_id
    LEFT JOIN users AS reviewer ON reviewer.id = annotation_tasks.reviewed_by_user_id`;
  type ExportTaskRow = {
    task_id: string; document_id: string; document_folder: string; document_title: string; creator: string; repository: string; collection_name: string; document_type: string; page_count: number;
    assignee_id: string; assignee_display_name: string; assignee_role: UserRole; reviewer_id: string | null; reviewer_display_name: string | null;
    workflow_status: WorkflowStatus; blocked_from_status: "pending" | "in_progress" | null; due_at: string | null; note: string; last_saved_at: string | null; submitted_at: string | null; reviewed_at: string | null; created_at: string; updated_at: string; annotation_state_version: number
  };
  const taskRows = taskId === null
    ? db.query<ExportTaskRow, []>(`${taskSql} ORDER BY annotation_tasks.id`).all()
    : db.query<ExportTaskRow, [string]>(`${taskSql} WHERE annotation_tasks.id = ? ORDER BY annotation_tasks.id`).all(taskId);
  const pageQuery = db.query<TaskPageRow & { width: number | null; height: number | null }, [string]>(taskPageSql("WHERE annotation_task_pages.task_id = ? ORDER BY annotation_task_pages.task_page_order"));
  return taskRows.map((row) => ({
    task: { id: row.task_id, documentId: row.document_id, documentTitle: row.document_title, assigneeUserId: row.assignee_id, assigneeDisplayName: row.assignee_display_name, workflowStatus: row.workflow_status, blockedFromStatus: row.blocked_from_status, dueAt: row.due_at, note: row.note, lastSavedAt: row.last_saved_at, submittedAt: row.submitted_at, reviewedAt: row.reviewed_at, createdAt: row.created_at, updatedAt: row.updated_at },
    document: { id: row.document_id, folderName: row.document_folder, title: row.document_title, creator: row.creator, repository: row.repository, collectionName: row.collection_name, documentType: row.document_type, pageCount: row.page_count },
    assignee: { id: row.assignee_id, displayName: row.assignee_display_name, role: row.assignee_role },
    reviewer: row.reviewer_id === null || row.reviewer_display_name === null ? null : { id: row.reviewer_id, displayName: row.reviewer_display_name },
    stateVersion: row.annotation_state_version,
    relations: retrieveTaskRelations(row.task_id, db),
    pages: pageQuery.all(row.task_id).map((page) => ({ taskPage: toTaskPage(page), state: retrieveCurrentTaskPageState(page.id, db), imageWidth: page.width, imageHeight: page.height }))
  }));
}

export function listAdminPreviewOptions(documentPageId: string, user: CurrentUser | null, db: Database = getDatabase()): AdminPreviewOption[] {
  const importOptions: AdminPreviewOption[] = listImportSourcesForPage(documentPageId, db).map((source) => ({ kind: "import_candidate", label: `import: ${source.name}`, importSourceId: source.id }));
  if (user === null) return importOptions;
  const assigneeFilter = user.role === "admin" ? "" : " AND annotation_tasks.assignee_user_id = ?";
  const params = user.role === "admin" ? [documentPageId] : [documentPageId, user.id];
  const taskPageOptions = db.query<{ task_id: string; task_page_id: string; workflow_status: WorkflowStatus; assignee: string; saved_at: string }, string[]>(`SELECT annotation_tasks.id AS task_id, annotation_tasks.workflow_status, annotation_task_pages.id AS task_page_id, annotation_task_pages.last_saved_at AS saved_at, users.display_name AS assignee FROM annotation_task_pages JOIN annotation_tasks ON annotation_tasks.id = annotation_task_pages.task_id JOIN users ON users.id = annotation_tasks.assignee_user_id WHERE annotation_task_pages.document_page_id = ? AND annotation_task_pages.last_saved_at IS NOT NULL${assigneeFilter} ORDER BY annotation_task_pages.last_saved_at DESC`).all(...params).map((row) => ({ kind: "task_page_state" as const, label: `${row.assignee}: ${row.workflow_status}`, taskId: row.task_id, taskPageId: row.task_page_id, workflowStatus: row.workflow_status, savedAt: row.saved_at }));
  return [...importOptions, ...taskPageOptions];
}

export function submitTask(taskId: string, user: CurrentUser, db: Database = getDatabase()): void {
  const task = assertCanViewTask(taskId, user, db);
  if (task.workflowStatus !== "in_progress") throw error(400, { message: "Only in_progress tasks can be submitted." });
  const unsavedTaskPageCount = countUnsavedTaskPages(taskId, db);
  const commentBody = unsavedTaskPageCount > 0 ? `Submitted with ${unsavedTaskPageCount} unsaved task page${unsavedTaskPageCount === 1 ? "" : "s"}.` : undefined;
  transitionTaskWorkflow({ taskId, user, beforeStatus: task.workflowStatus, afterStatus: "submitted", operationCode: "task.submitted", commentBody, commentType: "note", unsavedTaskPageCount }, db);
}

export function reviewTask(taskId: string, user: CurrentUser, db: Database = getDatabase()): void {
  if (user.role !== "admin") throw error(403, { message: "Only admin can review tasks." });
  const task = assertCanViewTask(taskId, user, db);
  if (task.workflowStatus !== "submitted") throw error(400, { message: "Only submitted tasks can be reviewed." });
  transitionTaskWorkflow({ taskId, user, beforeStatus: task.workflowStatus, afterStatus: "reviewed", operationCode: "task.reviewed" }, db);
}

export function updateTaskAssignee(input: { taskId: string; assigneeUserId: string }, user: CurrentUser, db: Database = getDatabase()): void {
  if (user.role !== "admin") throw error(403, { message: "Only admin can update task assignees." });
  const assignee = db.query<{ id: string }, [string]>("SELECT id FROM users WHERE id = ?").get(input.assigneeUserId);
  if (assignee === null) throw error(404, { message: "Assignee was not found." });
  const result = db.query("UPDATE annotation_tasks SET assignee_user_id = ?, updated_at = ? WHERE id = ?").run(input.assigneeUserId, new Date().toISOString(), input.taskId);
  if (result.changes === 0) throw error(404, { message: "Task was not found." });
}

export function returnTaskToProgress(input: { taskId: string; body: string; taskPageId?: string }, user: CurrentUser, db: Database = getDatabase()): void {
  if (user.role !== "admin") throw error(403, { message: "Only admin can return tasks." });
  const task = assertCanViewTask(input.taskId, user, db);
  if (task.workflowStatus !== "submitted" && task.workflowStatus !== "reviewed") throw error(400, { message: "Only submitted or reviewed tasks can be returned." });
  if (input.taskPageId !== undefined) assertTaskPageBelongsToTask(input.taskId, input.taskPageId, db);
  transitionTaskWorkflow({ taskId: input.taskId, taskPageId: input.taskPageId, user, beforeStatus: task.workflowStatus, afterStatus: "in_progress", operationCode: "task.returned", commentBody: input.body }, db);
}

export function blockTask(input: { taskId: string; body: string }, user: CurrentUser, db: Database = getDatabase()): void {
  if (user.role !== "admin") throw error(403, { message: "Only admin can block tasks." });
  const task = assertCanViewTask(input.taskId, user, db);
  if (task.workflowStatus !== "pending" && task.workflowStatus !== "in_progress") throw error(400, { message: "Only pending or in_progress tasks can be blocked." });
  transitionTaskWorkflow({ taskId: input.taskId, user, beforeStatus: task.workflowStatus, afterStatus: "blocked", operationCode: "task.blocked", commentBody: input.body }, db);
}

export function unblockTask(taskId: string, user: CurrentUser, db: Database = getDatabase()): void {
  if (user.role !== "admin") throw error(403, { message: "Only admin can unblock tasks." });
  const task = assertCanViewTask(taskId, user, db);
  if (task.workflowStatus !== "blocked" || task.blockedFromStatus === null) throw error(400, { message: "Only blocked tasks can be unblocked." });
  transitionTaskWorkflow({ taskId, user, beforeStatus: task.workflowStatus, afterStatus: task.blockedFromStatus, operationCode: "task.unblocked" }, db);
}

export type TaskCommentRecord = { id: string; taskId: string; taskPageId: string | null; authorDisplayName: string; commentType: string; body: string; createdAt: string };

export function listCommentsForTaskPage(taskId: string, taskPageId: string, db: Database = getDatabase()): TaskCommentRecord[] {
  assertTaskPageBelongsToTask(taskId, taskPageId, db);
  return db.query<{ id: string; task_id: string; annotation_task_page_id: string | null; author_display_name: string; comment_type: string; body: string; created_at: string }, [string, string]>(`SELECT task_comments.*, users.display_name AS author_display_name FROM task_comments JOIN users ON users.id = task_comments.author_user_id WHERE task_comments.task_id = ? AND task_comments.annotation_task_page_id = ? ORDER BY task_comments.created_at DESC`).all(taskId, taskPageId).map((row) => ({ id: row.id, taskId: row.task_id, taskPageId: row.annotation_task_page_id, authorDisplayName: row.author_display_name, commentType: row.comment_type, body: row.body, createdAt: row.created_at }));
}

export function createReviewComment(input: { taskId: string; taskPageId: string; body: string }, user: CurrentUser, db: Database = getDatabase()): void {
  if (user.role !== "admin") throw error(403, { message: "Only admin can comment task pages." });
  const now = new Date().toISOString();
  db.run("BEGIN IMMEDIATE");
  try {
    assertTaskPageBelongsToTask(input.taskId, input.taskPageId, db);
    const commentId = crypto.randomUUID();
    db.query(`INSERT INTO task_comments (id, task_id, annotation_task_page_id, author_user_id, comment_type, body, created_at) VALUES (?, ?, ?, ?, 'review', ?, ?)`).run(commentId, input.taskId, input.taskPageId, user.id, input.body, now);
    db.run("COMMIT");
  } catch (caught) {
    if (db.inTransaction) db.run("ROLLBACK");
    throw caught;
  }
}

function transitionTaskWorkflow(input: { taskId: string; taskPageId?: string; user: CurrentUser; beforeStatus: WorkflowStatus; afterStatus: WorkflowStatus; operationCode: "task.submitted" | "task.reviewed" | "task.returned" | "task.blocked" | "task.unblocked"; commentBody?: string; commentType?: "return" | "blocked" | "note"; unsavedTaskPageCount?: number }, db: Database): void {
  const now = new Date().toISOString();
  db.run("BEGIN IMMEDIATE");
  try {
    // 入口の確認後に状態が変わっていても古い before status で event を残さないよう、write transaction 内で再確認する。
    const currentTask = assertCanViewTask(input.taskId, input.user, db);
    if (currentTask.workflowStatus !== input.beforeStatus) throw error(400, { message: "Task workflow status changed before this transition." });
    if (input.taskPageId !== undefined) assertTaskPageBelongsToTask(input.taskId, input.taskPageId, db);

    // review/return/block の補足コメントは workflow event と同じ transaction で保存する。
    if (input.commentBody !== undefined && input.commentBody.trim() !== "") {
      const commentType = input.commentType ?? (input.operationCode === "task.blocked" ? "blocked" : "return");
      db.query(`INSERT INTO task_comments (id, task_id, annotation_task_page_id, author_user_id, comment_type, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`).run(crypto.randomUUID(), input.taskId, input.taskPageId ?? null, input.user.id, commentType, input.commentBody, now);
    }

    // blocked は復帰先を blocked_from_status に保持し、それ以外の遷移では復帰情報を消す。
    if (input.afterStatus === "blocked") {
      db.query(`UPDATE annotation_tasks SET workflow_status = 'blocked', blocked_from_status = ?, updated_at = ? WHERE id = ?`).run(input.beforeStatus, now, input.taskId);
    } else {
      db.query(`UPDATE annotation_tasks SET workflow_status = ?, blocked_from_status = NULL, submitted_at = CASE WHEN ? = 'submitted' THEN ? ELSE submitted_at END, reviewed_at = CASE WHEN ? = 'reviewed' THEN ? ELSE reviewed_at END, reviewed_by_user_id = CASE WHEN ? = 'reviewed' THEN ? ELSE reviewed_by_user_id END, updated_at = ? WHERE id = ?`).run(input.afterStatus, input.afterStatus, now, input.afterStatus, now, input.afterStatus, input.user.id, now, input.taskId);
    }

    db.query(`INSERT INTO task_workflow_events (id, task_id, actor_user_id, event_code, before_status, after_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`).run(crypto.randomUUID(), input.taskId, input.user.id, input.operationCode, input.beforeStatus, input.afterStatus, now);
    db.run("COMMIT");
  } catch (caught) {
    if (db.inTransaction) db.run("ROLLBACK");
    throw caught;
  }
}

function countUnsavedTaskPages(taskId: string, db: Database): number {
  return db.query<{ count: number }, [string]>("SELECT COUNT(*) AS count FROM annotation_task_pages WHERE task_id = ? AND last_saved_at IS NULL").get(taskId)?.count ?? 0;
}

function assertTaskPageBelongsToTask(taskId: string, taskPageId: string, db: Database): void {
  const row = db.query<{ id: string }, [string, string]>("SELECT id FROM annotation_task_pages WHERE task_id = ? AND id = ?").get(taskId, taskPageId);
  if (row === null) throw error(400, { message: "Task page does not belong to the selected task." });
}

function taskPageSql(whereClause: string): string {
  // task page 取得で常に必要な document folder と file name を含む SQL fragment を組み立てる。
  return `SELECT annotation_task_pages.*, document_pages.file_name, document_pages.width, document_pages.height, documents.folder_name AS document_folder
    FROM annotation_task_pages
    JOIN document_pages ON document_pages.id = annotation_task_pages.document_page_id
    JOIN documents ON documents.id = document_pages.document_id
    ${whereClause}`;
}

export function assertCanViewTask(taskId: string, user: CurrentUser, db: Database): AnnotationTask {
  // task の存在と閲覧権限を同時に確認し、repository 内の入口で共通の 404/403 にする。
  const row = db.query<TaskRow, [string]>(`SELECT annotation_tasks.*, documents.title AS document_title, users.display_name AS assignee_display_name FROM annotation_tasks JOIN documents ON documents.id = annotation_tasks.document_id JOIN users ON users.id = annotation_tasks.assignee_user_id WHERE annotation_tasks.id = ?`).get(taskId);
  if (row === null) throw error(404, { message: "Task was not found." });
  if (user.role !== "admin" && row.assignee_user_id !== user.id) throw error(403, { message: "Task access denied." });
  return toTask(row);
}

function toTask(row: TaskRow): AnnotationTask {
  return { id: row.id, documentId: row.document_id, documentTitle: row.document_title, assigneeUserId: row.assignee_user_id, assigneeDisplayName: row.assignee_display_name, workflowStatus: row.workflow_status, blockedFromStatus: row.blocked_from_status, dueAt: row.due_at, note: row.note, lastSavedAt: row.last_saved_at, submittedAt: row.submitted_at, reviewedAt: row.reviewed_at };
}

function toTaskPage(row: TaskPageRow): AnnotationTaskPage {
  return { id: row.id, documentFolder: row.document_folder, taskId: row.task_id, documentPageId: row.document_page_id, fileName: row.file_name, taskPageOrder: row.task_page_order, lastSavedAt: row.last_saved_at };
}
