import { error } from "@sveltejs/kit";
import type { Database } from "bun:sqlite";
import { getDatabase } from "../db";
import { emptyConsiderationFingerprint, isConsiderationUpdate, type ConsiderationUpdate } from "$lib/annotation/considerations";
import { buildImageUrls } from "./settings";
import { assertCanViewTask, retrieveTaskPageForAccess } from "./tasks";
import type { BoxConsideration, BoxConsiderationSummary, CurrentUser } from "$lib/types/domain";

type ConsiderationRow = {
  node_id: string;
  consideration_memo: string;
  consideration_created_by_user_id: string;
  consideration_created_at: string;
  creator_name: string;
};

export class ConsiderationConflictError extends Error {}

export function listTaskPageConsiderations(taskId: string, taskPageId: string, user: CurrentUser, db: Database = getDatabase()): BoxConsideration[] {
  retrieveTaskPageForAccess(taskId, taskPageId, user, db);
  return db.query<ConsiderationRow, [string]>(`${considerationSelect}
    WHERE nodes.annotation_task_page_id = ? AND nodes.node_type = 'box' AND nodes.consideration_memo IS NOT NULL`).all(taskPageId).map(toConsideration);
}

export function retrieveBoxConsideration(taskId: string, taskPageId: string, boxId: string, user: CurrentUser, db: Database = getDatabase()): BoxConsideration | null {
  retrieveTaskPageForAccess(taskId, taskPageId, user, db);
  const node = db.query<{ node_id: string }, [string, string]>("SELECT node_id FROM annotation_nodes WHERE annotation_task_page_id = ? AND node_type = 'box' AND node_id = ?").get(taskPageId, boxId);
  if (node === null) throw error(404, { message: "Box was not found." });
  const row = db.query<ConsiderationRow, [string, string]>(`${considerationSelect}
    WHERE nodes.annotation_task_page_id = ? AND nodes.node_type = 'box' AND nodes.node_id = ? AND nodes.consideration_memo IS NOT NULL`).get(taskPageId, boxId);
  return row === null ? null : toConsideration(row);
}

export function updateBoxConsideration(taskId: string, taskPageId: string, boxId: string, user: CurrentUser, input: ConsiderationUpdate, db: Database = getDatabase()): BoxConsideration | null {
  if (!isConsiderationUpdate(input)) throw error(400, { message: "Invalid consideration." });
  db.run("BEGIN IMMEDIATE");
  try {
    const current = retrieveBoxConsideration(taskId, taskPageId, boxId, user, db);
    // 同じ操作の再送は、最初に登録した人と日時を変えずに成功させる。
    if ((current?.memo ?? null) === input.memo) {
      db.run("COMMIT");
      return current;
    }
    if ((current?.fingerprint ?? emptyConsiderationFingerprint) !== input.baseFingerprint) throw new ConsiderationConflictError();
    const creator = input.memo === null ? null : current?.createdByUserId ?? user.id;
    const createdAt = input.memo === null ? null : current?.createdAt ?? new Date().toISOString();
    db.query(`UPDATE annotation_nodes SET consideration_memo = ?, consideration_created_by_user_id = ?, consideration_created_at = ?
      WHERE annotation_task_page_id = ? AND node_type = 'box' AND node_id = ?`).run(input.memo, creator, createdAt, taskPageId, boxId);
    const result = retrieveBoxConsideration(taskId, taskPageId, boxId, user, db);
    db.run("COMMIT");
    return result;
  } catch (caught) {
    if (db.inTransaction) db.run("ROLLBACK");
    throw caught;
  }
}

export const considerationsPageSize = 50;

export function listTaskConsiderationCounts(user: CurrentUser, db: Database = getDatabase()): Map<string, number> {
  const access = user.role === "admin" ? "" : " AND tasks.assignee_user_id = ?";
  const params = user.role === "admin" ? [] : [user.id];
  const rows = db.query<{ task_id: string; count: number }, string[]>(`SELECT pages.task_id, COUNT(*) AS count
    FROM annotation_nodes AS nodes
    JOIN annotation_task_pages AS pages ON pages.id = nodes.annotation_task_page_id
    JOIN annotation_tasks AS tasks ON tasks.id = pages.task_id
    WHERE nodes.node_type = 'box' AND nodes.consideration_memo IS NOT NULL${access}
    GROUP BY pages.task_id`).all(...params);
  return new Map(rows.map((row) => [row.task_id, row.count]));
}

type SummaryRow = ConsiderationRow & {
  task_id: string; task_page_id: string; document_title: string; document_folder: string;
  file_name: string; task_page_order: number; width: number | null; height: number | null;
  x1_normalized: number; y1_normalized: number; x2_normalized: number; y2_normalized: number;
};

export function listConsiderations(user: CurrentUser, { page, taskId }: { page: number; taskId: string | null }, db: Database = getDatabase()): { entries: BoxConsiderationSummary[]; total: number } {
  if (!Number.isSafeInteger(page) || page < 1 || page > 1_000_000) throw error(400, { message: "Invalid page." });
  if (taskId !== null) assertCanViewTask(taskId, user, db);
  const access = user.role === "admin" ? "" : " AND tasks.assignee_user_id = ?";
  const params = user.role === "admin" ? [] : [user.id];
  const taskFilter = taskId === null ? "" : " AND tasks.id = ?";
  if (taskId !== null) params.push(taskId);
  const from = `FROM annotation_nodes AS nodes
    JOIN annotation_task_pages AS pages ON pages.id = nodes.annotation_task_page_id
    JOIN annotation_tasks AS tasks ON tasks.id = pages.task_id
    JOIN document_pages AS images ON images.id = pages.document_page_id
    JOIN documents ON documents.id = images.document_id
    JOIN users AS creators ON creators.id = nodes.consideration_created_by_user_id
    WHERE nodes.node_type = 'box' AND nodes.consideration_memo IS NOT NULL${access}${taskFilter}`;
  const total = db.query<{ count: number }, string[]>(`SELECT COUNT(*) AS count ${from}`).get(...params)?.count ?? 0;
  const rows = db.query<SummaryRow, (string | number)[]>(`SELECT nodes.*, creators.display_name AS creator_name,
    tasks.id AS task_id, pages.id AS task_page_id, documents.title AS document_title, documents.folder_name AS document_folder,
    images.file_name, images.width, images.height, pages.task_page_order ${from}
    ORDER BY nodes.consideration_created_at DESC, pages.id, nodes.node_id LIMIT ? OFFSET ?`).all(...params, considerationsPageSize, (page - 1) * considerationsPageSize);
  const imageUrls = buildImageUrls(rows.map((row) => ({ documentFolder: row.document_folder, pageFileName: row.file_name })), db);
  return { total, entries: rows.map((row, index) => ({ ...toConsideration(row), taskId: row.task_id, taskPageId: row.task_page_id,
    documentTitle: row.document_title, fileName: row.file_name, pageNumber: row.task_page_order, imageUrl: imageUrls[index], imageWidth: row.width, imageHeight: row.height,
    xyxyNormalized: [row.x1_normalized, row.y1_normalized, row.x2_normalized, row.y2_normalized] })) };
}

const considerationSelect = `SELECT nodes.*, creators.display_name AS creator_name FROM annotation_nodes AS nodes
  JOIN users AS creators ON creators.id = nodes.consideration_created_by_user_id`;

function toConsideration(row: ConsiderationRow): BoxConsideration {
  return { boxId: row.node_id, memo: row.consideration_memo, createdByUserId: row.consideration_created_by_user_id,
    createdByDisplayName: row.creator_name, createdAt: row.consideration_created_at,
    fingerprint: new Bun.CryptoHasher("sha256").update(JSON.stringify([row.consideration_memo, row.consideration_created_by_user_id, row.consideration_created_at])).digest("hex") };
}
