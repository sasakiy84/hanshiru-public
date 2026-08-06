import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Database } from "bun:sqlite";
import { retrieveTaskEditorState, saveTaskPageState } from "../src/lib/server/repositories/task-state";
import type { CurrentUser } from "../src/lib/types/domain";

const annotator: CurrentUser = { id: "annotator", loginId: "annotator", displayName: "Annotator", role: "annotator", locale: "ja" };
let directory: string;
let databasePath: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "hanshiru-export-"));
  databasePath = join(directory, "app.sqlite");
  const migrate = spawnSync("bun", ["scripts/migrate.ts"], { cwd: process.cwd(), env: { ...process.env, DATABASE_URL: databasePath }, encoding: "utf8" });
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

afterEach(() => rmSync(directory, { recursive: true, force: true }));

describe("annotation export CLI", () => {
  it("exports format v2 current state and each qualified relation once", () => {
    const output = join(directory, "export");
    const result = spawnSync("bun", ["scripts/export-annotations.ts", "--output", output], { cwd: process.cwd(), env: { ...process.env, DATABASE_URL: databasePath }, encoding: "utf8" });
    expect(result.status).toBe(0);
    const manifest = JSON.parse(readFileSync(join(output, "task", "task.json"), "utf8")) as { formatVersion: number; stateVersion: number; relations: Array<{ relationId: string }>; pages: Array<{ exported: boolean; reason?: string }> };
    const page = JSON.parse(readFileSync(join(output, "task", "book", "001.json"), "utf8")) as { annotations: { boxes: Array<{ boxId: string }>; edges: unknown[] } };
    expect(manifest).toMatchObject({ formatVersion: 2, stateVersion: 2, relations: [{ relationId: "cross" }] });
    expect(manifest.pages).toMatchObject([{ exported: true }, { exported: true }, { exported: false, reason: "not_saved" }]);
    expect(page.annotations).toMatchObject({ boxes: [{ boxId: "local" }], edges: [] });
  });

  it("refuses to overwrite an existing output directory", () => {
    const output = join(directory, "export");
    spawnSync("bun", ["scripts/export-annotations.ts", "--output", output], { cwd: process.cwd(), env: { ...process.env, DATABASE_URL: databasePath }, encoding: "utf8" });
    const retry = spawnSync("bun", ["scripts/export-annotations.ts", "--output", output], { cwd: process.cwd(), env: { ...process.env, DATABASE_URL: databasePath }, encoding: "utf8" });
    expect(retry.status).toBe(1);
    expect(retry.stderr).toContain("output directory already exists");
    expect(existsSync(join(output, "task", "task.json"))).toBe(true);
  });
});
