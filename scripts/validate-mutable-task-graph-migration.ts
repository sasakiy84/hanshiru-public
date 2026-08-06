import type { Database } from "bun:sqlite";
import type { WorkflowStatus } from "../src/lib/types/domain";

const WORKFLOW_CODES = ["task.submitted", "task.reviewed", "task.returned", "task.blocked", "task.unblocked"] as const;
type WorkflowCode = (typeof WORKFLOW_CODES)[number];

type OperationRow = {
  id: string;
  task_id: string;
  annotation_task_page_id: string | null;
  actor_user_id: string;
  operation_code: string;
  payload_json: string;
};

type DimensionRow = {
  document_page_id: string;
  width: number | null;
  height: number | null;
  image_width: number | null;
  image_height: number | null;
};

export class MutableTaskGraphMigrationPreflightError extends Error {
  readonly diagnostics: string[];

  constructor(diagnostics: string[]) {
    super(`schema 4 preflight failed:\n${diagnostics.map((diagnostic) => `- ${diagnostic}`).join("\n")}`);
    this.name = "MutableTaskGraphMigrationPreflightError";
    this.diagnostics = diagnostics;
  }
}

export function validateMutableTaskGraphMigration(db: Database): void {
  const diagnostics = [
    ...validateDocumentDimensions(db),
    ...validateCommentRows(db),
    ...validateOperationRows(db)
  ];
  if (diagnostics.length > 0) {
    throw new MutableTaskGraphMigrationPreflightError(diagnostics);
  }
}

function validateCommentRows(db: Database): string[] {
  const rows = db.query<{ id: string; task_id: string; annotation_task_page_id: string | null; author_user_id: string }, []>(`
    SELECT id, task_id, annotation_task_page_id, author_user_id FROM task_comments ORDER BY id
  `).all();
  const diagnostics: string[] = [];
  for (const row of rows) {
    if (db.query<{ id: string }, [string]>("SELECT id FROM annotation_tasks WHERE id = ?").get(row.task_id) === null) diagnostics.push(`comment ${row.id} references missing task ${row.task_id}`);
    if (db.query<{ id: string }, [string]>("SELECT id FROM users WHERE id = ?").get(row.author_user_id) === null) diagnostics.push(`comment ${row.id} references missing author ${row.author_user_id}`);
    if (row.annotation_task_page_id !== null) {
      const page = db.query<{ task_id: string }, [string]>("SELECT task_id FROM annotation_task_pages WHERE id = ?").get(row.annotation_task_page_id);
      if (page === null || page.task_id !== row.task_id) diagnostics.push(`comment ${row.id} task page does not belong to task ${row.task_id}`);
    }
  }
  return diagnostics;
}

function validateDocumentDimensions(db: Database): string[] {
  const rows = db.query<DimensionRow, []>(`
    SELECT
      document_pages.id AS document_page_id,
      document_pages.width,
      document_pages.height,
      annotation_revisions.image_width,
      annotation_revisions.image_height
    FROM document_pages
    LEFT JOIN annotation_task_pages
      ON annotation_task_pages.document_page_id = document_pages.id
    LEFT JOIN annotation_revisions
      ON annotation_revisions.annotation_task_page_id = annotation_task_pages.id
     AND annotation_revisions.revision_number = (
       SELECT MAX(candidate.revision_number)
       FROM annotation_revisions AS candidate
       WHERE candidate.annotation_task_page_id = annotation_task_pages.id
     )
    WHERE document_pages.width IS NULL OR document_pages.height IS NULL
    ORDER BY document_pages.id
  `).all();
  const byPage = new Map<string, { width: number | null; height: number | null; candidates: Set<string> }>();
  for (const row of rows) {
    const entry = byPage.get(row.document_page_id) ?? { width: row.width, height: row.height, candidates: new Set<string>() };
    if (row.image_width !== null && row.image_height !== null) {
      entry.candidates.add(`${row.image_width}:${row.image_height}`);
    }
    byPage.set(row.document_page_id, entry);
  }

  const diagnostics: string[] = [];
  for (const [pageId, entry] of byPage) {
    const candidates = [...entry.candidates].sort();
    if (candidates.length > 1) {
      diagnostics.push(`document page ${pageId} has conflicting latest revision dimensions; existing=${entry.width ?? "null"}x${entry.height ?? "null"}; candidates=${candidates.join(",")}`);
      continue;
    }
    if (candidates.length === 1) {
      const [candidateWidth, candidateHeight] = candidates[0].split(":").map(Number);
      if ((entry.width !== null && entry.width !== candidateWidth) || (entry.height !== null && entry.height !== candidateHeight)) {
        diagnostics.push(`document page ${pageId} dimensions disagree; existing=${entry.width ?? "null"}x${entry.height ?? "null"}; candidate=${candidates[0]}`);
      }
    }
  }
  return diagnostics;
}

function validateOperationRows(db: Database): string[] {
  const rows = db.query<OperationRow, []>(`
    SELECT id, task_id, annotation_task_page_id, actor_user_id, operation_code, payload_json
    FROM annotation_operations
    ORDER BY task_id, operation_sequence
  `).all();
  const diagnostics: string[] = [];
  for (const row of rows) {
    let payload: unknown;
    try {
      payload = JSON.parse(row.payload_json);
    } catch {
      diagnostics.push(`operation ${row.id} payload is malformed JSON`);
      continue;
    }
    if (!isRecord(payload)) {
      diagnostics.push(`operation ${row.id} payload must be an object`);
      continue;
    }
    if (typeof payload.code !== "string" || payload.code !== row.operation_code) {
      diagnostics.push(`operation ${row.id} code mismatch: column=${row.operation_code}; payload=${String(payload.code)}`);
      continue;
    }
    if (!isWorkflowCode(row.operation_code)) {
      continue;
    }
    diagnostics.push(...validateWorkflowOperation(row, payload, db));
  }
  return diagnostics;
}

function validateWorkflowOperation(row: OperationRow, payload: Record<string, unknown>, db: Database): string[] {
  const diagnostics: string[] = [];
  const code = row.operation_code as WorkflowCode;
  const allowedKeys = new Set(["schemaVersion", "code", "taskId", "beforeStatus", "afterStatus"]);
  if (code === "task.submitted" || code === "task.returned" || code === "task.blocked") allowedKeys.add("commentId");
  if (code === "task.submitted") allowedKeys.add("unsavedTaskPageCount");
  const unknownKeys = Object.keys(payload).filter((key) => !allowedKeys.has(key));
  if (unknownKeys.length > 0) diagnostics.push(`operation ${row.id} has unknown or disallowed fields: ${unknownKeys.sort().join(",")}`);
  if (payload.schemaVersion !== 1) diagnostics.push(`operation ${row.id} schemaVersion must be 1`);
  if (payload.taskId !== row.task_id) diagnostics.push(`operation ${row.id} taskId does not match its task row`);
  if (row.annotation_task_page_id !== null) diagnostics.push(`operation ${row.id} workflow event must not reference a task page`);

  const taskExists = db.query<{ id: string }, [string]>("SELECT id FROM annotation_tasks WHERE id = ?").get(row.task_id) !== null;
  const actorExists = db.query<{ id: string }, [string]>("SELECT id FROM users WHERE id = ?").get(row.actor_user_id) !== null;
  if (!taskExists) diagnostics.push(`operation ${row.id} references missing task ${row.task_id}`);
  if (!actorExists) diagnostics.push(`operation ${row.id} references missing actor ${row.actor_user_id}`);

  const before = payload.beforeStatus;
  const after = payload.afterStatus;
  if (!isWorkflowStatus(before) || !isWorkflowStatus(after) || !isAllowedTransition(code, before, after)) {
    diagnostics.push(`operation ${row.id} has invalid transition ${String(before)} -> ${String(after)} for ${code}`);
  }

  if ("commentId" in payload && payload.commentId !== undefined) {
    if (typeof payload.commentId !== "string" || payload.commentId === "") {
      diagnostics.push(`operation ${row.id} commentId must be a non-empty string`);
    } else {
      const comment = db.query<{ task_id: string }, [string]>("SELECT task_id FROM task_comments WHERE id = ?").get(payload.commentId);
      if (comment === null || comment.task_id !== row.task_id) diagnostics.push(`operation ${row.id} references an orphan comment ${payload.commentId}`);
    }
  }
  if ("unsavedTaskPageCount" in payload && payload.unsavedTaskPageCount !== undefined && (!Number.isInteger(payload.unsavedTaskPageCount) || Number(payload.unsavedTaskPageCount) < 0)) {
    diagnostics.push(`operation ${row.id} unsavedTaskPageCount must be a non-negative integer`);
  }
  return diagnostics;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isWorkflowCode(value: string): value is WorkflowCode {
  return (WORKFLOW_CODES as readonly string[]).includes(value);
}

function isWorkflowStatus(value: unknown): value is WorkflowStatus {
  return value === "pending" || value === "in_progress" || value === "submitted" || value === "reviewed" || value === "blocked";
}

function isAllowedTransition(code: WorkflowCode, before: WorkflowStatus, after: WorkflowStatus): boolean {
  if (code === "task.submitted") return before === "in_progress" && after === "submitted";
  if (code === "task.reviewed") return before === "submitted" && after === "reviewed";
  if (code === "task.returned") return (before === "submitted" || before === "reviewed") && after === "in_progress";
  if (code === "task.blocked") return (before === "pending" || before === "in_progress") && after === "blocked";
  return before === "blocked" && (after === "pending" || after === "in_progress");
}
