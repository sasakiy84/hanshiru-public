// Seeds local demo images and optional annotation snapshots from the configured dataset directory.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, parse } from "node:path";
import { getDatabase } from "../src/lib/server/db";
import { configuredDatasetRoot, protectedDocumentImageBaseUrl, resolveDatasetRoot } from "../src/lib/server/dataset-files";
import { importMetadataDocuments, type MetadataDocumentInput } from "../src/lib/server/repositories/documents";
import { persistImportedAnnotationSnapshot } from "../src/lib/server/repositories/imports";
import { upsertSetting } from "../src/lib/server/repositories/settings";
import { insertTaskWithPages } from "../src/lib/server/repositories/task-sql";
import type { CurrentUser, ParserType } from "../src/lib/types/domain";

type DemoPage = {
  fileName: string;
  pageOrder: number;
  width: number | null;
  height: number | null;
};

type ImageSize = {
  width: number;
  height: number;
};

type AnnotationSeedSource = {
  name: string;
  parserType: ParserType;
  directory: string;
};

const datasetRoot = resolveDatasetRoot();
const imageRoot = join(datasetRoot, "images");
const demoTaskNotePrefix = "Demo dataset task";
const demoTaskStates = ["pending", "in_progress", "submitted", "reviewed", "blocked"] as const;
type DemoTaskState = (typeof demoTaskStates)[number];
const annotationSources: AnnotationSeedSource[] = [
  { name: "Azure layout demo", parserType: "azure_layout", directory: join(datasetRoot, "azure-annotations") },
  { name: "Previous saved demo", parserType: "saved_payload", directory: join(datasetRoot, "previous-saved-annotations") }
];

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
upsertSetting("metadata_base_url", configuredDatasetRoot(), admin);

seedDemoGraphTypes();

const documents = readDemoDocuments();
const metadataResult = importMetadataDocuments(documents, admin);
const taskCount = seedDemoTasks(admin);
const snapshotCount = seedAnnotationSnapshots(admin);

console.log(`seeded demo documents: ${metadataResult.documentCount}`);
console.log(`seeded demo pages: ${metadataResult.pageCount}`);
console.log(`seeded demo tasks: ${taskCount}`);
console.log(`seeded annotation snapshots: ${snapshotCount}`);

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
  // 実ファイルの画像サイズを読み、metadata に不足している page width/height を補う。
  return readdirSync(documentDirectory)
    .filter((fileName: string) => isImageFile(fileName))
    .sort(comparePageFileNames)
    .map((fileName: string, index: number): DemoPage => {
      const size = readJpegSize(join(documentDirectory, fileName));
      return {
        fileName,
        pageOrder: index + 1,
        width: size?.width ?? null,
        height: size?.height ?? null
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

function seedAnnotationSnapshots(adminUser: CurrentUser): number {
  // 既存の demo payload を import snapshot として保存し、preview と取り込み確認で使える状態にする。
  let count = 0;
  for (const source of annotationSources) {
    if (!existsSync(source.directory)) continue;
    const sourceId = ensureImportSource(source, adminUser.id);
    for (const documentFolder of readdirSync(source.directory).sort((left: string, right: string) => left.localeCompare(right))) {
      const documentDirectory = join(source.directory, documentFolder);
      if (!statSync(documentDirectory).isDirectory()) continue;
      for (const jsonFileName of readdirSync(documentDirectory).filter((fileName: string) => fileName.endsWith(".json")).sort(comparePageFileNames)) {
        const documentPageId = retrieveDocumentPageId(documentFolder, jsonFileName);
        if (documentPageId === null) continue;
        const sourceFilePath = join(documentDirectory, jsonFileName);
        const rawPayload = JSON.parse(readFileSync(sourceFilePath, "utf8")) as unknown;
        persistImportedAnnotationSnapshot({
          importSourceId: sourceId,
          documentPageId,
          sourceFilePath,
          rawPayload: addDemoGraphAnnotations(source, jsonFileName, rawPayload)
        }, adminUser);
        count += 1;
      }
    }
  }
  return count;
}

function addDemoGraphAnnotations(source: AnnotationSeedSource, jsonFileName: string, rawPayload: unknown): unknown {
  // seed box の先頭数件から group と edge を組み立て、graph UI の表示と編集を確認できる payload にする。
  if (source.name !== "Previous saved demo") return rawPayload;
  const payload = rawPayload as { annotations?: { boxes?: Array<Record<string, unknown>>; groups?: Array<Record<string, unknown>>; edges?: Array<Record<string, unknown>> } };
  const annotations = payload.annotations ?? {};
  const boxes = annotations.boxes ?? [];
  if (boxes.length < 3) return rawPayload;

  const pageKey = parse(jsonFileName).name.replace(/[^0-9A-Za-z_-]/g, "-");
  for (const [index, box] of boxes.entries()) {
    if (typeof box.box_id !== "string" || box.box_id.trim() === "") {
      box.box_id = `demo-${pageKey}-box-${index}`;
    }
  }
  const firstBoxId = String(boxes[0]?.box_id);
  const secondBoxId = String(boxes[1]?.box_id);
  const thirdBoxId = String(boxes[2]?.box_id);
  const groupId = `demo-${pageKey}-group-main`;
  annotations.boxes = boxes;
  annotations.groups = [
    {
      group_id: groupId,
      group_type_id: "demo-group-related-boxes",
      label: "demo group",
      members: [
        { member_id: `demo-${pageKey}-member-0`, member_type: "box", member_box_id: firstBoxId, member_order: 0 },
        { member_id: `demo-${pageKey}-member-1`, member_type: "box", member_box_id: secondBoxId, member_order: 1 }
      ]
    }
  ];
  annotations.edges = [
    {
      edge_id: `demo-${pageKey}-edge-reading-0`,
      relation_type_id: "demo-relation-reading-order",
      source: { node_type: "box", box_id: firstBoxId },
      target: { node_type: "box", box_id: secondBoxId }
    },
    {
      edge_id: `demo-${pageKey}-edge-group-0`,
      relation_type_id: "demo-relation-reading-order",
      source: { node_type: "group", group_id: groupId },
      target: { node_type: "box", box_id: thirdBoxId }
    }
  ];
  payload.annotations = annotations;
  return payload;
}

function ensureImportSource(source: AnnotationSeedSource, adminUserId: string): string {
  // demo import source は名前で再利用し、parser type や説明が変わった場合だけ更新する。
  const now = new Date().toISOString();
  const existing = db.query<{ id: string }, [string]>("SELECT id FROM annotation_import_sources WHERE name = ?").get(source.name);
  if (existing !== null) {
    db.query("UPDATE annotation_import_sources SET parser_type = ?, description = ?, updated_at = ? WHERE id = ?").run(
      source.parserType,
      "Seeded from the configured demo dataset directory.",
      now,
      existing.id
    );
    return existing.id;
  }

  const id = crypto.randomUUID();
  db.query(
    `INSERT INTO annotation_import_sources
     (id, name, parser_type, description, created_by_user_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, source.name, source.parserType, "Seeded from the configured demo dataset directory.", adminUserId, now, now);
  return id;
}

function retrieveDocumentPageId(documentFolder: string, annotationFileName: string): string | null {
  // document folder と page file 名から seed 対象 page を探す。見つからない場合は snapshot 作成を止める。
  const pageBaseName = parse(annotationFileName).name;
  const row = db.query<{ id: string }, [string, string]>(
    `SELECT document_pages.id
     FROM document_pages
     JOIN documents ON documents.id = document_pages.document_id
     WHERE documents.folder_name = ? AND document_pages.file_name LIKE ?
     ORDER BY document_pages.file_name
     LIMIT 1`
  ).get(documentFolder, `${pageBaseName}.%`);
  return row?.id ?? null;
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

function readJpegSize(path: string): ImageSize | null {
  // JPEG header の SOF marker だけを読み、画像全体を decode せず width/height を取得する。
  const buffer = readFileSync(path);
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;

  let offset = 2;
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) return null;
    const marker = buffer[offset + 1];
    const segmentLength = buffer.readUInt16BE(offset + 2);
    if (isStartOfFrameMarker(marker)) {
      return {
        height: buffer.readUInt16BE(offset + 5),
        width: buffer.readUInt16BE(offset + 7)
      };
    }
    offset += 2 + segmentLength;
  }
  return null;
}

function isStartOfFrameMarker(marker: number): boolean {
  return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
}
