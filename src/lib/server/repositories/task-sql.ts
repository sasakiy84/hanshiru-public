// task と task page の SQLite 保存形式だけを扱う。認可、検証、transaction は呼び出し側が担う。
import type { Database } from "bun:sqlite";
import type { WorkflowStatus } from "../../types/domain";

export type TaskPageInsert = {
  id: string;
  documentPageId: string;
  lastSavedAt: string | null;
  createdAt: string;
};

export type TaskWithPagesInsert = {
  id: string;
  documentId: string;
  assigneeUserId: string;
  workflowStatus: WorkflowStatus;
  blockedFromStatus: "pending" | "in_progress" | null;
  dueAt: string | null;
  note: string;
  lastSavedAt: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  reviewedByUserId: string | null;
  createdAt: string;
  updatedAt: string;
  pages: TaskPageInsert[];
};

export function insertTaskWithPages(
  db: Database,
  input: TaskWithPagesInsert,
): void {
  db.query(
    `INSERT INTO annotation_tasks
       (id, document_id, assignee_user_id, workflow_status, blocked_from_status, due_at, note, last_saved_at, submitted_at, reviewed_at, reviewed_by_user_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    input.id,
    input.documentId,
    input.assigneeUserId,
    input.workflowStatus,
    input.blockedFromStatus,
    input.dueAt,
    input.note,
    input.lastSavedAt,
    input.submittedAt,
    input.reviewedAt,
    input.reviewedByUserId,
    input.createdAt,
    input.updatedAt,
  );

  const insertPage = db.query(
    `INSERT INTO annotation_task_pages
       (id, task_id, document_page_id, task_page_order, last_saved_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  input.pages.forEach((page, index) => {
    insertPage.run(
      page.id,
      input.id,
      page.documentPageId,
      index + 1,
      page.lastSavedAt,
      page.createdAt,
    );
  });
}
