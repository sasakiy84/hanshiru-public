// Seeds demo document metadata and tasks from the configured dataset directory.
import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join, parse } from "node:path";
import { getDatabase } from "../src/lib/server/db";
import { protectedDocumentImageBaseUrl, resolveImageRoot } from "../src/lib/server/dataset-files";
import { importMetadataDocuments } from "../src/lib/server/repositories/documents";
import { upsertSetting } from "../src/lib/server/repositories/settings";
import { insertTaskWithPages } from "../src/lib/server/repositories/task-sql";
import type { CurrentUser, MetadataDocumentInput } from "../src/lib/types/domain";

type DemoPage = {
  fileName: string;
  pageOrder: number;
  width: number | null;
  height: number | null;
};

const imageRoot = resolveImageRoot();
const demoTaskNotePrefix = "Demo dataset task";
const demoTaskStates = ["pending", "in_progress", "submitted", "reviewed", "blocked"] as const;
type DemoTaskState = (typeof demoTaskStates)[number];

const db = getDatabase();
const admin = db.query<CurrentUser, []>(
  "SELECT id, login_id AS loginId, display_name AS displayName, role, locale FROM users WHERE role = 'admin' ORDER BY created_at LIMIT 1"
).get();

if (admin === null) {
  console.error("admin user is required. Run bun run admin:create first.");
  process.exit(1);
}

if (!existsSync(imageRoot)) {
  console.error(`demo image directory was not found: ${imageRoot}`);
  process.exit(1);
}

upsertSetting("image_base_url", protectedDocumentImageBaseUrl, admin);
upsertSetting("image_path_template", "{documentFolder}/{pageFileName}", admin);
upsertSetting("image_root_directory", imageRoot, admin);
upsertSetting("metadata_base_url", dirname(imageRoot), admin);

seedDemoGraphTypes();

const documents = readDemoDocuments();
const metadataResult = importMetadataDocuments(documents, admin);
const taskCount = seedDemoTasks(admin);

console.log(`seeded demo documents: ${metadataResult.documentCount}`);
console.log(`seeded demo pages: ${metadataResult.pageCount}`);
console.log(`seeded demo tasks: ${taskCount}`);

function seedDemoGraphTypes(): void {
  // demo で使う relation/group type を固定 id で upsert し、E2E が表示名で安定して選べるようにする。
  const now = new Date().toISOString();
  db.query(
    `INSERT INTO annotation_relation_types
     (id, name, description_markdown, color_main, sort_order, is_selectable, created_at, updated_at)
     VALUES ('demo-relation-reading-order', 'reading order', 'デモ用の読み順エッジです。', '#0f766e', 10, 1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       description_markdown = excluded.description_markdown,
       color_main = excluded.color_main,
       sort_order = excluded.sort_order,
       is_selectable = excluded.is_selectable,
       updated_at = excluded.updated_at`
  ).run(now, now);
  db.query(
    `INSERT INTO annotation_group_types
     (id, name, description_markdown, color_main, sort_order, is_selectable, created_at, updated_at)
     VALUES ('demo-group-related-boxes', 'related boxes', 'デモ用の関連矩形グループです。', '#2563eb', 10, 1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       description_markdown = excluded.description_markdown,
       color_main = excluded.color_main,
       sort_order = excluded.sort_order,
       is_selectable = excluded.is_selectable,
       updated_at = excluded.updated_at`
  ).run(now, now);
}

function readDemoDocuments(): MetadataDocumentInput[] {
  // metadata JSON から demo 対象の document だけを読み、seed 用の page 情報を付けて返す。
  return readdirSync(imageRoot)
    .filter((entryName: string) => statSync(join(imageRoot, entryName)).isDirectory())
    .sort((left: string, right: string) => left.localeCompare(right))
    .map((folderName: string): MetadataDocumentInput => {
      const pages = readDemoPages(join(imageRoot, folderName));
      return {
        folderName,
        title: folderName,
        creator: "",
        repository: "",
        collectionName: "demo",
        documentType: "image",
        thumbnailFileName: pages[0]?.fileName ?? "",
        pages
      };
    })
    .filter((document: MetadataDocumentInput) => document.pages.length > 0);
}

function readDemoPages(documentDirectory: string): DemoPage[] {
  // 画像一覧からページ順を作る。寸法は通常の注釈保存時に実画像から記録する。
  return readdirSync(documentDirectory)
    .filter((fileName: string) => isImageFile(fileName))
    .sort(comparePageFileNames)
    .map((fileName: string, index: number): DemoPage => {
      return {
        fileName,
        pageOrder: index + 1,
        width: null,
        height: null
      };
    });
}

function seedDemoTasks(adminUser: CurrentUser): number {
  // demo user と document page を結び、空のcurrent stateとworkflow遷移を持つtaskを作る。
  const now = new Date().toISOString();
  const assignees = db.query<{ id: string }, []>("SELECT id FROM users WHERE role IN ('annotator', 'admin') ORDER BY CASE role WHEN 'annotator' THEN 0 ELSE 1 END, created_at").all();
  const assigneeIds = assignees.length === 0 ? [adminUser.id] : assignees.map((user: { id: string }) => user.id);
  const documents = db.query<{ id: string }, []>("SELECT id FROM documents ORDER BY title, folder_name").all();
  const existingTask = db.query<{ id: string }, [string, string]>(
    "SELECT id FROM annotation_tasks WHERE document_id = ? AND note = ?"
  );
  const pagesByDocument = db.query<{ id: string }, [string]>(
    "SELECT id FROM document_pages WHERE document_id = ? ORDER BY page_order, file_name, id"
  );

  let createdCount = 0;
  db.run("BEGIN IMMEDIATE");
  try {
    for (const [documentIndex, document] of documents.entries()) {
      const state = demoTaskStates[documentIndex % demoTaskStates.length];
      const note = `${demoTaskNotePrefix}: ${state}`;
      if (existingTask.get(document.id, note) !== null) continue;
      const pages = pagesByDocument.all(document.id);
      if (pages.length === 0) continue;

      const taskId = crypto.randomUUID();
      const assigneeUserId = assigneeIds[documentIndex % assigneeIds.length];
      const taskTimestamps = demoTaskTimestamps(state, now, adminUser.id);
      insertTaskWithPages(db, {
        id: taskId,
        documentId: document.id,
        assigneeUserId,
        workflowStatus: state,
        blockedFromStatus: state === "blocked" ? "in_progress" : null,
        dueAt: state === "pending" ? null : "2026-07-01T09:00",
        note,
        lastSavedAt: taskTimestamps.lastSavedAt,
        submittedAt: taskTimestamps.submittedAt,
        reviewedAt: taskTimestamps.reviewedAt,
        reviewedByUserId: taskTimestamps.reviewedByUserId,
        createdAt: now,
        updatedAt: now,
        pages: pages.map((page, pageIndex) => ({
          id: crypto.randomUUID(),
          documentPageId: page.id,
          lastSavedAt: pageIndex === 0 && state !== "pending" ? now : null,
          createdAt: now
        }))
      });
      if (state !== "pending") {
        db.query("UPDATE annotation_tasks SET annotation_state_version = 1 WHERE id = ?").run(taskId);
      }
      if (state === "submitted" || state === "reviewed") {
        insertDemoWorkflowEvent(taskId, assigneeUserId, "task.submitted", "in_progress", "submitted", now);
      }
      if (state === "reviewed") {
        insertDemoWorkflowEvent(taskId, adminUser.id, "task.reviewed", "submitted", "reviewed", now);
      }
      if (state === "blocked") {
        insertDemoWorkflowEvent(taskId, adminUser.id, "task.blocked", "in_progress", "blocked", now);
      }
      createdCount += 1;
    }
    db.run("COMMIT");
    return createdCount;
  } catch (caught) {
    if (db.inTransaction) db.run("ROLLBACK");
    throw caught;
  }
}

function insertDemoWorkflowEvent(taskId: string, actorUserId: string, eventCode: "task.submitted" | "task.reviewed" | "task.blocked", beforeStatus: DemoTaskState, afterStatus: DemoTaskState, createdAt: string): void {
  db.query("INSERT INTO task_workflow_events (id, task_id, actor_user_id, event_code, before_status, after_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(crypto.randomUUID(), taskId, actorUserId, eventCode, beforeStatus, afterStatus, createdAt);
}

function demoTaskTimestamps(state: DemoTaskState, now: string, adminUserId: string): { lastSavedAt: string | null; submittedAt: string | null; reviewedAt: string | null; reviewedByUserId: string | null } {
  if (state === "pending") return { lastSavedAt: null, submittedAt: null, reviewedAt: null, reviewedByUserId: null };
  if (state === "in_progress" || state === "blocked") return { lastSavedAt: now, submittedAt: null, reviewedAt: null, reviewedByUserId: null };
  if (state === "submitted") return { lastSavedAt: now, submittedAt: now, reviewedAt: null, reviewedByUserId: null };
  return { lastSavedAt: now, submittedAt: now, reviewedAt: now, reviewedByUserId: adminUserId };
}

function isImageFile(fileName: string): boolean {
  const extension = parse(fileName).ext.toLowerCase();
  return extension === ".jpg" || extension === ".jpeg" || extension === ".png" || extension === ".webp";
}

function comparePageFileNames(left: string, right: string): number {
  return (readPageOrder(left) ?? Number.MAX_SAFE_INTEGER) - (readPageOrder(right) ?? Number.MAX_SAFE_INTEGER)
    || left.localeCompare(right);
}

function readPageOrder(fileName: string): number | null {
  const match = /^(\d+)/.exec(parse(fileName).name);
  return match === null ? null : Number(match[1]);
}
