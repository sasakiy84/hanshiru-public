import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, unlinkSync } from "node:fs";
import { createCanvas } from "canvas";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Database } from "bun:sqlite";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { resetDatabaseForTest } from "../src/lib/server/db";
import { retrieveTaskEditorState, saveTaskPageState } from "../src/lib/server/repositories/task-state";
import { GET } from "../src/routes/api/tasks/[taskId]/annotations/+server";
import type { CurrentUser } from "../src/lib/types/domain";

const annotator: CurrentUser = { id: "annotator", loginId: "annotator", displayName: "Annotator", role: "annotator", locale: "ja" };
let directory: string;
let databasePath: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "hanshiru-export-"));
  databasePath = join(directory, "app.sqlite");
  mkdirSync(join(directory, "images", "book"), { recursive: true });
  writeFileSync(join(directory, "images", "book", "001.jpg"), createCanvas(320, 240).toBuffer("image/jpeg"));
  writeFileSync(join(directory, "images", "book", "002.jpg"), createCanvas(640, 480).toBuffer("image/jpeg"));
  const migrate = spawnSync("bun", ["scripts/migrate.ts"], { cwd: process.cwd(), env: { ...process.env, DATABASE_URL: databasePath, HANSHIRU_IMAGE_ROOT: join(directory, "images") }, encoding: "utf8" });
  if (migrate.status !== 0) throw new Error(migrate.stderr);
  const db = new Database(databasePath);
  const now = "2026-08-02T12:00:00.000Z";
  db.query("INSERT INTO users (id, login_id, display_name, role, password_hash, created_at, updated_at) VALUES (?, ?, ?, 'annotator', 'hash', ?, ?)").run(annotator.id, annotator.loginId, annotator.displayName, now, now);
  db.query("INSERT INTO documents (id, folder_name, title, thumbnail_file_name, page_count) VALUES ('doc', 'book', 'Book', '001.jpg', 3)").run();
  db.query("INSERT INTO document_pages (id, document_id, file_name, page_order, width, height) VALUES ('p1', 'doc', '001.jpg', 1, 1000, 2000), ('p2', 'doc', '002.jpg', 2, 1000, 2000), ('p3', 'doc', '003.jpg', 3, 1000, 2000)").run();
  db.query("INSERT INTO annotation_tasks (id, document_id, assignee_user_id, workflow_status, created_at, updated_at) VALUES ('task', 'doc', ?, 'pending', ?, ?)").run(annotator.id, now, now);
  db.query("INSERT INTO annotation_task_pages (id, task_id, document_page_id, task_page_order, created_at) VALUES ('tp1', 'task', 'p1', 1, ?), ('tp2', 'task', 'p2', 2, ?), ('tp3', 'task', 'p3', 3, ?)").run(now, now, now);
  db.query("INSERT INTO annotation_relation_types (id, name, color_main, sort_order, created_at, updated_at) VALUES ('rel', 'continues', '#000', 1, ?, ?)").run(now, now);
  const s2 = retrieveTaskEditorState("task", "tp2", annotator, db);
  const saved2 = saveTaskPageState("task", "tp2", annotator, { contractVersion: 2, baseStateVersion: 0, baseScopeFingerprint: s2.scopeFingerprint, boxes: [{ boxId: "remote", xyxyNormalized: [0.4, 0.4, 0.5, 0.5], categoryIds: [], confidence: 1, text: "Remote" }], groups: [], relations: [] }, db);
  const s1 = retrieveTaskEditorState("task", "tp1", annotator, db);
  saveTaskPageState("task", "tp1", annotator, { contractVersion: 2, baseStateVersion: saved2.stateVersion, baseScopeFingerprint: s1.scopeFingerprint, boxes: [{ boxId: "local", xyxyNormalized: [0.1, 0.2, 0.3, 0.4], categoryIds: [], confidence: 1, text: "Local" }], groups: [], relations: [{ relationId: "cross", relationTypeIds: ["rel"], source: { taskPageId: "tp1", nodeType: "box", nodeId: "local" }, target: { taskPageId: "tp2", nodeType: "box", nodeId: "remote" } }] }, db);
  db.close();
});

afterEach(() => {
  resetDatabaseForTest();
  vi.unstubAllEnvs();
  rmSync(directory, { recursive: true, force: true });
});

describe("annotation export CLI", () => {
  it("exports format v2 current state and each qualified relation once", () => {
    const output = join(directory, "export");
    const result = spawnSync("bun", ["scripts/export-annotations.ts", "--output", output], { cwd: process.cwd(), env: { ...process.env, DATABASE_URL: databasePath, HANSHIRU_IMAGE_ROOT: join(directory, "images") }, encoding: "utf8" });
    expect(result.status).toBe(0);
    const manifest = JSON.parse(readFileSync(join(output, "task", "task.json"), "utf8")) as { formatVersion: number; stateVersion: number; relations: Array<{ relationId: string }>; pages: Array<{ exported: boolean; reason?: string }> };
    const page = JSON.parse(readFileSync(join(output, "task", "book", "001.json"), "utf8")) as { metadata: { imageWidth: number; imageHeight: number }; annotations: { boxes: Array<{ boxId: string }>; edges: unknown[] } };
    expect(manifest).toMatchObject({ formatVersion: 2, stateVersion: 2, relations: [{ relationId: "cross" }] });
    expect(manifest.pages).toMatchObject([{ exported: true }, { exported: true }, { exported: false, reason: "not_saved" }]);
    expect(page.metadata).toMatchObject({ imageWidth: 320, imageHeight: 240 });
    expect(page.annotations).toMatchObject({ boxes: [{ boxId: "local" }], edges: [] });
  });

  it("refuses to overwrite an existing output directory", () => {
    const output = join(directory, "export");
    spawnSync("bun", ["scripts/export-annotations.ts", "--output", output], { cwd: process.cwd(), env: { ...process.env, DATABASE_URL: databasePath, HANSHIRU_IMAGE_ROOT: join(directory, "images") }, encoding: "utf8" });
    const retry = spawnSync("bun", ["scripts/export-annotations.ts", "--output", output], { cwd: process.cwd(), env: { ...process.env, DATABASE_URL: databasePath, HANSHIRU_IMAGE_ROOT: join(directory, "images") }, encoding: "utf8" });
    expect(retry.status).toBe(1);
    expect(retry.stderr).toContain("output directory already exists");
    expect(existsSync(join(output, "task", "task.json"))).toBe(true);
  });
});


it("does not leave a partial export when a saved page image is missing", () => {
  unlinkSync(join(directory, "images", "book", "002.jpg"));
  const output = join(directory, "export");
  const result = spawnSync("bun", ["scripts/export-annotations.ts", "--output", output], { cwd: process.cwd(), env: { ...process.env, DATABASE_URL: databasePath, HANSHIRU_IMAGE_ROOT: join(directory, "images") }, encoding: "utf8" });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("cannot read image dimensions: book/002.jpg");
  expect(existsSync(output)).toBe(false);
  const db = new Database(databasePath, { readonly: true });
  try { expect(db.query("SELECT width,height FROM document_pages WHERE id = 'p1'").get()).toEqual({ width: 1000, height: 2000 }); }
  finally { db.close(); }
});

describe("task annotation JSON", () => {
  beforeEach(() => vi.stubEnv("DATABASE_URL", databasePath));

  it("returns the same saved task data for browser view and download", async () => {
    const view = await getTaskJson("task", annotator);
    const download = await getTaskJson("task", annotator, "?download=1");
    expect(view.status).toBe(200);
    expect(view.headers.get("content-type")).toContain("application/json");
    expect(view.headers.get("cache-control")).toContain("no-store");
    expect(view.headers.get("content-disposition")).toBe('inline; filename="annotations-task.json"');
    expect(download.status).toBe(200);
    expect(download.headers.get("content-disposition")).toBe('attachment; filename="annotations-task.json"');
    const body: unknown = await view.json();
    expect(await download.json()).toEqual(body);
    expect(body).toMatchObject({
      taskId: "task",
      pages: [
        { taskPageId: "tp1", annotations: { boxes: [{ boxId: "local" }] } },
        { taskPageId: "tp2", annotations: { boxes: [{ boxId: "remote" }] } },
        { taskPageId: "tp3", lastSavedAt: null, annotations: null },
      ],
      relations: [{ relationId: "cross", source: { taskPageId: "tp1" }, target: { taskPageId: "tp2" } }],
    });
  });

  it("requires task viewing access for both links", async () => {
    const other = { ...annotator, id: "other-annotator" };
    const admin = { ...other, role: "admin" as const };
    expect((await getTaskJson("task", null)).status).toBe(401);
    const forbidden = await getTaskJson("task", other, "?download=1");
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toMatchObject({ error: { code: "forbidden" } });
    expect((await getTaskJson("missing", admin)).status).toBe(404);
    expect((await getTaskJson("task", admin)).status).toBe(200);
  });
});

async function getTaskJson(taskId: string, currentUser: CurrentUser | null, search = ""): Promise<Response> {
  const url = new URL(`http://example.test/api/tasks/${taskId}/annotations${search}`);
  return await GET({
    request: new Request(url),
    url,
    params: { taskId },
    locals: { currentUser, locale: "ja", messages: messagesByLocale.ja },
  } as Parameters<typeof GET>[0]);
}
