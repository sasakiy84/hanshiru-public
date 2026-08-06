import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { Database } from "bun:sqlite";
import { APP_SCHEMA_VERSION, assertSchemaVersion } from "../src/lib/server/db";
import { validateMutableTaskGraphMigration } from "../scripts/validate-mutable-task-graph-migration";

describe("schema version check", () => {
  it("fails before migrations are applied", () => {
    const db = new Database(":memory:");
    try {
      expect(() => assertSchemaVersion(db)).toThrow(`run bun run db:migrate before starting schema ${APP_SCHEMA_VERSION}`);
    } finally {
      db.close();
    }
  });

  it("fails when the database is newer than the app schema", () => {
    const db = new Database(":memory:");
    try {
      db.run(`CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, checksum TEXT NOT NULL, applied_at TEXT NOT NULL, checksum_updated_at TEXT, checksum_update_reason TEXT)`);
      db.query("INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (?, 'future', 'checksum', ?)").run(APP_SCHEMA_VERSION + 1, new Date().toISOString());

      expect(() => assertSchemaVersion(db)).toThrow("restore a compatible backup");
    } finally {
      db.close();
    }
  });
});

describe("migration runner", () => {
  it("renumbers existing task pages per task without changing document page order", () => {
    const db = createSchema3Database();
    try {
      db.run(readFileSync("migrations/00004_mutable_task_graph.sql", "utf8"));
      const now = seedSchema4Identity(db);
      db.query("INSERT INTO document_pages (id, document_id, file_name, page_order) VALUES ('p0', 'd1', '000.jpg', 0), ('p1', 'd1', '001-002.jpg', 1), ('p3', 'd1', '003-004.jpg', 3), ('p5', 'd1', '005-006.jpg', 5)").run();
      db.query("UPDATE documents SET page_count = 4 WHERE id = 'd1'").run();
      db.query("INSERT INTO annotation_tasks (id, document_id, assignee_user_id, workflow_status, created_at, updated_at) VALUES ('t1', 'd1', 'u1', 'pending', ?, ?), ('t2', 'd1', 'u1', 'pending', ?, ?)").run(now, now, now, now);
      db.query("INSERT INTO annotation_task_pages (id, task_id, document_page_id, task_page_order, created_at) VALUES ('tp0', 't1', 'p0', 0, ?), ('tp1', 't1', 'p1', 1, ?), ('tp3', 't1', 'p3', 3, ?), ('tp5', 't1', 'p5', 5, ?), ('other3', 't2', 'p3', 3, ?), ('other5', 't2', 'p5', 3, ?)").run(now, now, now, now, now, now);

      db.run(readFileSync("migrations/00005_sequential_task_page_order.sql", "utf8"));

      expect(db.query<{ task_id: string; id: string; task_page_order: number }, []>("SELECT task_id, id, task_page_order FROM annotation_task_pages ORDER BY task_id, task_page_order").all()).toEqual([
        { task_id: "t1", id: "tp0", task_page_order: 1 },
        { task_id: "t1", id: "tp1", task_page_order: 2 },
        { task_id: "t1", id: "tp3", task_page_order: 3 },
        { task_id: "t1", id: "tp5", task_page_order: 4 },
        { task_id: "t2", id: "other3", task_page_order: 1 },
        { task_id: "t2", id: "other5", task_page_order: 2 }
      ]);
      expect(db.query<{ page_order: number }, []>("SELECT page_order FROM document_pages ORDER BY page_order").all()).toEqual([
        { page_order: 0 },
        { page_order: 1 },
        { page_order: 3 },
        { page_order: 5 }
      ]);
    } finally {
      db.close();
    }
  });

  it("migrates schema 3 with A2 empty annotation state and B1 workflow records", () => {
    const db = createSchema3Database();
    try {
      const now = "2026-08-02T00:00:00.000Z";
      db.query("INSERT INTO users (id, login_id, display_name, role, password_hash, created_at, updated_at) VALUES ('u1', 'u1', 'User', 'annotator', 'hash', ?, ?)").run(now, now);
      db.query("INSERT INTO documents (id, folder_name, title, thumbnail_file_name, page_count) VALUES ('d1', 'doc', 'Doc', '001.jpg', 1)").run();
      db.query("INSERT INTO document_pages (id, document_id, file_name, page_order, width, height) VALUES ('p1', 'd1', '001.jpg', 1, NULL, NULL)").run();
      db.query("INSERT INTO annotation_tasks (id, document_id, assignee_user_id, workflow_status, last_saved_at, submitted_at, created_at, updated_at) VALUES ('t1', 'd1', 'u1', 'submitted', ?, ?, ?, ?)").run(now, now, now, now);
      db.query("INSERT INTO annotation_task_pages (id, task_id, document_page_id, task_page_order, last_saved_at, created_at) VALUES ('tp1', 't1', 'p1', 1, ?, ?)").run(now, now);
      db.query("INSERT INTO annotation_revisions (id, annotation_task_page_id, revision_number, operation_sequence_to, saved_by_user_id, image_width, image_height, payload_json, saved_at) VALUES ('r1', 'tp1', 1, 1, 'u1', 1000, 2000, '{}', ?)").run(now);
      db.query("INSERT INTO annotation_boxes (annotation_revision_id, box_id, x1_normalized, y1_normalized, x2_normalized, y2_normalized, confidence, box_order) VALUES ('r1', 'b1', 0.1, 0.1, 0.2, 0.2, 1, 0)").run();
      db.query("INSERT INTO task_comments (id, task_id, annotation_task_page_id, annotation_revision_id, author_user_id, comment_type, body, created_at) VALUES ('c1', 't1', 'tp1', 'r1', 'u1', 'note', 'submitted', ?)").run(now);
      db.query("INSERT INTO annotation_operations (id, task_id, annotation_task_page_id, operation_sequence, actor_user_id, operation_code, payload_json, created_at) VALUES ('o1', 't1', NULL, 1, 'u1', 'task.submitted', ?, ?)").run(JSON.stringify({ schemaVersion: 1, code: "task.submitted", taskId: "t1", beforeStatus: "in_progress", afterStatus: "submitted", commentId: "c1", unsavedTaskPageCount: 1 }), now);

      validateMutableTaskGraphMigration(db);
      db.run(readFileSync("migrations/00004_mutable_task_graph.sql", "utf8"));

      expect(db.query<{ annotation_state_version: number; workflow_status: string; last_saved_at: string | null; submitted_at: string | null }, []>("SELECT annotation_state_version, workflow_status, last_saved_at, submitted_at FROM annotation_tasks WHERE id = 't1'").get()).toEqual({ annotation_state_version: 0, workflow_status: "submitted", last_saved_at: null, submitted_at: now });
      expect(db.query<{ last_saved_at: string | null }, []>("SELECT last_saved_at FROM annotation_task_pages WHERE id = 'tp1'").get()?.last_saved_at).toBeNull();
      expect(db.query<{ width: number; height: number }, []>("SELECT width, height FROM document_pages WHERE id = 'p1'").get()).toEqual({ width: 1000, height: 2000 });
      expect(db.query<{ count: number }, []>("SELECT COUNT(*) AS count FROM annotation_nodes").get()?.count).toBe(0);
      expect(db.query<{ event_code: string; before_status: string; after_status: string }, []>("SELECT event_code, before_status, after_status FROM task_workflow_events").get()).toEqual({ event_code: "task.submitted", before_status: "in_progress", after_status: "submitted" });
      expect(db.query<{ body: string; task_page_id: string | null }, []>("SELECT body, annotation_task_page_id AS task_page_id FROM task_comments").get()).toEqual({ body: "submitted", task_page_id: "tp1" });
      const deletedTables = ["annotation_revisions", "annotation_operations", "annotation_revision_retention_protections", "annotation_boxes", "annotation_graph_groups", "annotation_graph_edges"];
      expect(db.query<{ name: string }, string[]>(`SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${deletedTables.map(() => "?").join(",")})`).all(...deletedTables)).toEqual([]);
      for (const table of ["annotation_nodes", "annotation_box_categories", "annotation_graph_group_members", "annotation_relations", "annotation_relation_type_members"]) {
        expect(db.query<{ count: number }, []>(`SELECT COUNT(*) AS count FROM ${table}`).get()?.count).toBe(0);
      }
      expect(db.query<{ table: string }, []>("PRAGMA foreign_key_check").all()).toEqual([]);
    } finally {
      db.close();
    }
  });

  it.each([
    ["malformed JSON", "not-json", "task.submitted"],
    ["column and payload code mismatch", JSON.stringify({ schemaVersion: 1, code: "task.reviewed", taskId: "t1", beforeStatus: "submitted", afterStatus: "reviewed" }), "task.submitted"],
    ["unknown workflow field", JSON.stringify({ schemaVersion: 1, code: "task.submitted", taskId: "t1", beforeStatus: "in_progress", afterStatus: "submitted", unexpected: true }), "task.submitted"],
    ["wrong schema version", JSON.stringify({ schemaVersion: 2, code: "task.submitted", taskId: "t1", beforeStatus: "in_progress", afterStatus: "submitted" }), "task.submitted"],
    ["task mismatch", JSON.stringify({ schemaVersion: 1, code: "task.submitted", taskId: "other", beforeStatus: "in_progress", afterStatus: "submitted" }), "task.submitted"],
    ["invalid transition", JSON.stringify({ schemaVersion: 1, code: "task.reviewed", taskId: "t1", beforeStatus: "pending", afterStatus: "reviewed" }), "task.reviewed"],
    ["disallowed comment", JSON.stringify({ schemaVersion: 1, code: "task.reviewed", taskId: "t1", beforeStatus: "submitted", afterStatus: "reviewed", commentId: "comment" }), "task.reviewed"],
    ["invalid unsaved page count", JSON.stringify({ schemaVersion: 1, code: "task.submitted", taskId: "t1", beforeStatus: "in_progress", afterStatus: "submitted", unsavedTaskPageCount: -1 }), "task.submitted"],
    ["orphan comment", JSON.stringify({ schemaVersion: 1, code: "task.submitted", taskId: "t1", beforeStatus: "in_progress", afterStatus: "submitted", commentId: "missing" }), "task.submitted"]
  ])("rejects schema 4 preflight for %s without changing schema 3", (_label, payload, columnCode) => {
    const db = createSchema3Database();
    try {
      const now = new Date().toISOString();
      db.query("INSERT INTO users (id, login_id, display_name, role, password_hash, created_at, updated_at) VALUES ('u1', 'u1', 'User', 'annotator', 'hash', ?, ?)").run(now, now);
      db.query("INSERT INTO documents (id, folder_name, title, thumbnail_file_name, page_count) VALUES ('d1', 'doc', 'Doc', '001.jpg', 0)").run();
      db.query("INSERT INTO annotation_tasks (id, document_id, assignee_user_id, workflow_status, created_at, updated_at) VALUES ('t1', 'd1', 'u1', 'in_progress', ?, ?)").run(now, now);
      db.query("INSERT INTO annotation_operations (id, task_id, annotation_task_page_id, operation_sequence, actor_user_id, operation_code, payload_json, created_at) VALUES ('bad-op', 't1', NULL, 1, 'u1', ?, ?, ?)").run(columnCode, payload, now);

      expect(() => validateMutableTaskGraphMigration(db)).toThrow(/operation bad-op/);
      expect(db.query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'annotation_revisions'").get()?.name).toBe("annotation_revisions");
      expect(db.query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'annotation_nodes'").get()).toBeNull();
    } finally {
      db.close();
    }
  });

  it("backfills a missing dimension only when all latest task-page candidates agree", () => {
    const db = createSchema3Database();
    try {
      const now = seedSchema3Identity(db);
      db.query("INSERT INTO document_pages (id, document_id, file_name, page_order, width, height) VALUES ('p1', 'd1', '001.jpg', 1, 1000, NULL)").run();
      for (const suffix of ["a", "b"]) {
        db.query("INSERT INTO annotation_tasks (id, document_id, assignee_user_id, workflow_status, created_at, updated_at) VALUES (?, 'd1', 'u1', 'pending', ?, ?)").run(`t-${suffix}`, now, now);
        db.query("INSERT INTO annotation_task_pages (id, task_id, document_page_id, task_page_order, created_at) VALUES (?, ?, 'p1', 1, ?)").run(`tp-${suffix}`, `t-${suffix}`, now);
        db.query("INSERT INTO annotation_revisions (id, annotation_task_page_id, revision_number, operation_sequence_to, saved_by_user_id, image_width, image_height, payload_json, saved_at) VALUES (?, ?, 1, 0, 'u1', 1000, 2000, '{}', ?)").run(`r-${suffix}`, `tp-${suffix}`, now);
      }

      validateMutableTaskGraphMigration(db);
      db.run(readFileSync("migrations/00004_mutable_task_graph.sql", "utf8"));

      expect(db.query<{ width: number; height: number }, []>("SELECT width, height FROM document_pages WHERE id = 'p1'").get()).toEqual({ width: 1000, height: 2000 });
    } finally {
      db.close();
    }
  });

  it("rejects conflicting latest dimensions before schema 3 is changed", () => {
    const db = createSchema3Database();
    try {
      const now = seedSchema3Identity(db);
      db.query("INSERT INTO document_pages (id, document_id, file_name, page_order) VALUES ('p1', 'd1', '001.jpg', 1)").run();
      for (const [suffix, height] of [["a", 2000], ["b", 2100]] as const) {
        db.query("INSERT INTO annotation_tasks (id, document_id, assignee_user_id, workflow_status, created_at, updated_at) VALUES (?, 'd1', 'u1', 'pending', ?, ?)").run(`t-${suffix}`, now, now);
        db.query("INSERT INTO annotation_task_pages (id, task_id, document_page_id, task_page_order, created_at) VALUES (?, ?, 'p1', 1, ?)").run(`tp-${suffix}`, `t-${suffix}`, now);
        db.query("INSERT INTO annotation_revisions (id, annotation_task_page_id, revision_number, operation_sequence_to, saved_by_user_id, image_width, image_height, payload_json, saved_at) VALUES (?, ?, 1, 0, 'u1', 1000, ?, '{}', ?)").run(`r-${suffix}`, `tp-${suffix}`, height, now);
      }

      expect(() => validateMutableTaskGraphMigration(db)).toThrow(/conflicting latest revision dimensions/);
      expect(db.query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'annotation_revisions'").get()?.name).toBe("annotation_revisions");
      expect(db.query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'annotation_nodes'").get()).toBeNull();
    } finally {
      db.close();
    }
  });

  it("rejects a preserved comment whose task page belongs to another task", () => {
    const db = createSchema3Database();
    try {
      const now = seedSchema3Identity(db);
      db.query("INSERT INTO document_pages (id, document_id, file_name, page_order) VALUES ('p1', 'd1', '001.jpg', 1)").run();
      db.query("INSERT INTO annotation_tasks (id, document_id, assignee_user_id, workflow_status, created_at, updated_at) VALUES ('t1', 'd1', 'u1', 'pending', ?, ?), ('t2', 'd1', 'u1', 'pending', ?, ?)").run(now, now, now, now);
      db.query("INSERT INTO annotation_task_pages (id, task_id, document_page_id, task_page_order, created_at) VALUES ('tp2', 't2', 'p1', 1, ?)").run(now);
      db.query("INSERT INTO task_comments (id, task_id, annotation_task_page_id, author_user_id, comment_type, body, created_at) VALUES ('bad-comment', 't1', 'tp2', 'u1', 'note', 'wrong page', ?)").run(now);

      expect(() => validateMutableTaskGraphMigration(db)).toThrow(/comment bad-comment task page does not belong/);
    } finally {
      db.close();
    }
  });

  it("enforces schema 4 qualified relation endpoints and current node subtypes", () => {
    const db = createSchema3Database();
    try {
      db.run(readFileSync("migrations/00004_mutable_task_graph.sql", "utf8"));
      const now = seedSchema4Identity(db);
      db.query("INSERT INTO document_pages (id, document_id, file_name, page_order) VALUES ('p1', 'd1', '001.jpg', 1), ('p2', 'd1', '002.jpg', 2)").run();
      db.query("INSERT INTO annotation_tasks (id, document_id, assignee_user_id, workflow_status, created_at, updated_at) VALUES ('t1', 'd1', 'u1', 'pending', ?, ?), ('t2', 'd1', 'u1', 'pending', ?, ?)").run(now, now, now, now);
      db.query("INSERT INTO annotation_task_pages (id, task_id, document_page_id, task_page_order, created_at) VALUES ('tp1', 't1', 'p1', 1, ?), ('tp2', 't2', 'p2', 1, ?)").run(now, now);
      db.query("INSERT INTO annotation_nodes (annotation_task_page_id, node_type, node_id, node_order, x1_normalized, y1_normalized, x2_normalized, y2_normalized, confidence) VALUES ('tp1', 'box', 'same-id', 0, 0, 0, 0.1, 0.1, 1), ('tp2', 'box', 'other', 0, 0, 0, 0.1, 0.1, 1)").run();
      db.query("INSERT INTO annotation_nodes (annotation_task_page_id, node_type, node_id, node_order) VALUES ('tp1', 'group', 'same-id', 1)").run();

      expect(db.query<{ count: number }, []>("SELECT COUNT(*) AS count FROM annotation_nodes WHERE node_id = 'same-id'").get()?.count).toBe(2);
      expect(() => db.query("INSERT INTO annotation_relations (task_id, relation_id, source_task_page_id, source_node_type, source_node_id, target_task_page_id, target_node_type, target_node_id, relation_type_key, relation_order) VALUES ('t1', 'bad', 'tp1', 'box', 'same-id', 'tp2', 'box', 'other', '', 0)").run()).toThrow();
      expect(() => db.query("INSERT INTO annotation_nodes (annotation_task_page_id, node_type, node_id, node_order, x1_normalized, y1_normalized, x2_normalized, y2_normalized, confidence) VALUES ('tp1', 'group', 'bad-group', 2, 0, 0, 1, 1, 1)").run()).toThrow();
      expect(db.query<unknown, []>("PRAGMA foreign_key_check").all()).toEqual([]);
    } finally {
      db.close();
    }
  });

  it("creates a serialized SQLite backup before applying pending migrations when backup is required", () => {
    const directory = mkdtempSync(join(tmpdir(), "hanshiru-migration-"));
    const databasePath = join(directory, "app.sqlite");
    try {
      const result = spawnSync("bun", ["scripts/migrate.ts"], {
        cwd: process.cwd(),
        env: { ...process.env, DATABASE_URL: databasePath, DB_MIGRATION_BACKUP: "1" },
        encoding: "utf8"
      });

      expect(result.status).toBe(0);
      expect(result.stdout).toContain("backup created:");
      expect(result.stdout).toContain("applying migrations/00001_initial.sql");
      const backupFiles = readdirSync(directory).filter((fileName: string) => fileName.startsWith("app.sqlite.backup-") && fileName.endsWith(".sqlite"));
      expect(backupFiles.length).toBe(1);

      const db = new Database(databasePath, { readonly: true });
      try {
        expect(db.query<{ version: number }, []>("SELECT MAX(version) AS version FROM schema_migrations").get()?.version).toBe(APP_SCHEMA_VERSION);
      } finally {
        db.close();
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("reports backup creation in dry-run without applying migrations", () => {
    const directory = mkdtempSync(join(tmpdir(), "hanshiru-migration-"));
    const databasePath = join(directory, "app.sqlite");
    try {
      const result = spawnSync("bun", ["scripts/migrate.ts", "--dry-run"], {
        cwd: process.cwd(),
        env: { ...process.env, DATABASE_URL: databasePath, DB_MIGRATION_BACKUP: "1" },
        encoding: "utf8"
      });

      expect(result.status).toBe(0);
      expect(result.stdout).toContain("pending migrations:");
      expect(result.stdout).toContain("backup: will be created");
      expect(readdirSync(directory).some((fileName: string) => fileName.includes("backup"))).toBe(false);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("enforces annotation graph relation, group, member, and edge constraints", () => {
    const db = new Database(":memory:");
    try {
      db.run("PRAGMA foreign_keys = ON");
      db.run(readFileSync("migrations/00001_initial.sql", "utf8"));
      db.run(readFileSync("migrations/00002_annotation_graph.sql", "utf8"));
      db.run(readFileSync("migrations/00003_graph_multi_types.sql", "utf8"));
      const now = new Date().toISOString();
      db.query("INSERT INTO users (id, login_id, display_name, role, locale, password_hash, created_at, updated_at) VALUES ('u1', 'u1', 'User', 'annotator', 'ja', 'hash', ?, ?)").run(now, now);
      db.query("INSERT INTO documents (id, folder_name, title, thumbnail_file_name, page_count) VALUES ('d1', 'doc', 'Doc', '001.jpg', 1)").run();
      db.query("INSERT INTO document_pages (id, document_id, file_name, page_order, width, height) VALUES ('p1', 'd1', '001.jpg', 1, 1000, 2000)").run();
      db.query("INSERT INTO annotation_tasks (id, document_id, assignee_user_id, workflow_status, created_at, updated_at) VALUES ('t1', 'd1', 'u1', 'pending', ?, ?)").run(now, now);
      db.query("INSERT INTO annotation_task_pages (id, task_id, document_page_id, task_page_order, created_at) VALUES ('tp1', 't1', 'p1', 1, ?)").run(now);
      db.query("INSERT INTO annotation_revisions (id, annotation_task_page_id, revision_number, operation_sequence_to, image_width, image_height, payload_json, saved_by_user_id, saved_at) VALUES ('r1', 'tp1', 1, 0, 1000, 2000, '{}', 'u1', ?)").run(now);
      db.query("INSERT INTO annotation_boxes (annotation_revision_id, box_id, x1_normalized, y1_normalized, x2_normalized, y2_normalized, confidence, text, box_order) VALUES ('r1', 'b1', 0.1, 0.1, 0.2, 0.2, 1, NULL, 0), ('r1', 'b2', 0.3, 0.3, 0.4, 0.4, 1, NULL, 1)").run();
      db.query("INSERT INTO annotation_relation_types (id, name, description_markdown, color_main, sort_order, is_selectable, created_at, updated_at) VALUES ('rel1', 'points to', '', '#0f766e', 1, 1, ?, ?)").run(now, now);
      db.query("INSERT INTO annotation_group_types (id, name, description_markdown, color_main, sort_order, is_selectable, created_at, updated_at) VALUES ('grp1', 'section', '', '#2563eb', 1, 1, ?, ?)").run(now, now);
      db.query("INSERT INTO annotation_graph_groups (annotation_revision_id, group_id, group_order) VALUES ('r1', 'g1', 0)").run();
      db.query("INSERT INTO annotation_graph_group_type_members (annotation_revision_id, group_id, group_type_id, member_order) VALUES ('r1', 'g1', 'grp1', 0)").run();
      db.query("INSERT INTO annotation_graph_group_members (member_id, annotation_revision_id, group_id, member_type, member_box_id, member_group_id, member_order) VALUES ('m1', 'r1', 'g1', 'box', 'b1', NULL, 0)").run();
      db.query("INSERT INTO annotation_graph_edges (annotation_revision_id, edge_id, source_node_type, source_node_id, source_box_id, source_group_id, target_node_type, target_node_id, target_box_id, target_group_id, relation_type_key, edge_order) VALUES ('r1', 'e1', 'box', 'b2', 'b2', NULL, 'group', 'g1', NULL, 'g1', 'rel1', 0)").run();
      db.query("INSERT INTO annotation_graph_edge_relation_type_members (annotation_revision_id, edge_id, relation_type_id, member_order) VALUES ('r1', 'e1', 'rel1', 0)").run();

      expect(() => db.query("INSERT INTO annotation_relation_types (id, name, description_markdown, color_main, sort_order, is_selectable, created_at, updated_at) VALUES ('rel2', 'points to', '', '#111111', 2, 1, ?, ?)").run(now, now)).toThrow();
      expect(() => db.query("INSERT INTO annotation_graph_group_members (member_id, annotation_revision_id, group_id, member_type, member_box_id, member_group_id, member_order) VALUES ('m2', 'r1', 'g1', 'box', 'missing-box', NULL, 1)").run()).toThrow();
      expect(() => db.query("INSERT INTO annotation_graph_group_members (member_id, annotation_revision_id, group_id, member_type, member_box_id, member_group_id, member_order) VALUES ('m3', 'r1', 'g1', 'box', NULL, NULL, 1)").run()).toThrow();
      expect(() => db.query("INSERT INTO annotation_graph_edges (annotation_revision_id, edge_id, source_node_type, source_node_id, source_box_id, source_group_id, target_node_type, target_node_id, target_box_id, target_group_id, relation_type_key, edge_order) VALUES ('r1', 'e2', 'box', 'b2', 'b2', NULL, 'group', 'g1', NULL, 'g1', 'rel1', 1)").run()).toThrow();
      expect(() => db.query("INSERT INTO annotation_graph_edges (annotation_revision_id, edge_id, source_node_type, source_node_id, source_box_id, source_group_id, target_node_type, target_node_id, target_box_id, target_group_id, relation_type_key, edge_order) VALUES ('r1', 'e3', 'box', 'b1', 'b1', NULL, 'box', 'b1', 'b1', NULL, 'rel1', 2)").run()).toThrow();
    } finally {
      db.close();
    }
  });

  it("does not record a failed migration and does not run later migrations", () => {
    const directory = mkdtempSync(join(tmpdir(), "hanshiru-migration-fail-"));
    const databasePath = join(directory, "app.sqlite");
    const migrationsDirectory = join(directory, "migrations");
    try {
      mkdirSync(migrationsDirectory);
      writeFileSync(join(migrationsDirectory, "00001_initial.sql"), "THIS IS NOT SQL;");
      writeFileSync(join(migrationsDirectory, "00002_later.sql"), "CREATE TABLE later_migration_marker (id TEXT PRIMARY KEY);");

      const result = spawnSync("bun", [join(process.cwd(), "scripts/migrate.ts")], {
        cwd: directory,
        env: { ...process.env, DATABASE_URL: databasePath },
        encoding: "utf8"
      });

      expect(result.status).not.toBe(0);
      expect(result.stdout).toContain("applying migrations/00001_initial.sql");
      expect(result.stdout).not.toContain("applying migrations/00002_later.sql");

      const db = new Database(databasePath, { readonly: true });
      try {
        expect(db.query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'").get()).toBeNull();
        expect(db.query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'later_migration_marker'").get()).toBeNull();
      } finally {
        db.close();
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("reports status, rejects checksum mismatch, and updates checksum only with an explicit reason", () => {
    const directory = mkdtempSync(join(tmpdir(), "hanshiru-migration-"));
    const databasePath = join(directory, "app.sqlite");
    try {
      const migrate = runMigrationCommand(databasePath, []);
      expect(migrate.status).toBe(0);

      const appliedStatus = runMigrationCommand(databasePath, ["--status"]);
      expect(appliedStatus.status).toBe(0);
      expect(appliedStatus.stdout).toContain("applied 1 initial");
      expect(appliedStatus.stdout).toContain("applied 2 annotation_graph");
      expect(appliedStatus.stdout).toContain("applied 3 graph_multi_types");

      const db = new Database(databasePath);
      let currentChecksum: string;
      try {
        currentChecksum = db.query<{ checksum: string }, []>("SELECT checksum FROM schema_migrations WHERE version = 1").get()?.checksum ?? "";
        db.query("UPDATE schema_migrations SET checksum = 'old-checksum' WHERE version = 1").run();
      } finally {
        db.close();
      }

      const mismatchStatus = runMigrationCommand(databasePath, ["--status"]);
      expect(mismatchStatus.status).toBe(0);
      expect(mismatchStatus.stdout).toContain("mismatch 1 initial");

      const mismatch = runMigrationCommand(databasePath, []);
      expect(mismatch.status).toBe(1);
      expect(mismatch.stderr).toContain("checksum mismatch: migrations/00001_initial.sql");

      const missingReason = runMigrationCommand(databasePath, ["--force-checksum"]);
      expect(missingReason.status).toBe(1);
      expect(missingReason.stderr).toContain("--force-checksum requires --reason.");

      const force = runMigrationCommand(databasePath, ["--force-checksum", "--reason", "accept comment-only migration edit"]);
      expect(force.status).toBe(0);
      expect(force.stdout).toContain("checksum updated: migrations/00001_initial.sql");

      const verifiedDb = new Database(databasePath, { readonly: true });
      try {
        const row = verifiedDb.query<{ checksum: string; checksum_updated_at: string | null; checksum_update_reason: string | null }, []>("SELECT checksum, checksum_updated_at, checksum_update_reason FROM schema_migrations WHERE version = 1").get();
        expect(row?.checksum).toBe(currentChecksum);
        expect(row?.checksum_updated_at).toBeTruthy();
        expect(row?.checksum_update_reason).toBe("accept comment-only migration edit");
      } finally {
        verifiedDb.close();
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
function runMigrationCommand(databasePath: string, args: string[]) {
  // migration CLI を別 process で実行し、stdout/stderr と終了 code を test で検証できる形にする。
  return spawnSync("bun", ["scripts/migrate.ts", ...args], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databasePath },
    encoding: "utf8"
  });
}

function createSchema3Database(): Database {
  const db = new Database(":memory:");
  db.run("PRAGMA foreign_keys = ON");
  db.run(readFileSync("migrations/00001_initial.sql", "utf8"));
  db.run(readFileSync("migrations/00002_annotation_graph.sql", "utf8"));
  db.run(readFileSync("migrations/00003_graph_multi_types.sql", "utf8"));
  return db;
}

function seedSchema3Identity(db: Database): string {
  const now = "2026-08-02T00:00:00.000Z";
  db.query("INSERT INTO users (id, login_id, display_name, role, password_hash, created_at, updated_at) VALUES ('u1', 'u1', 'User', 'annotator', 'hash', ?, ?)").run(now, now);
  db.query("INSERT INTO documents (id, folder_name, title, thumbnail_file_name, page_count) VALUES ('d1', 'doc', 'Doc', '001.jpg', 2)").run();
  return now;
}

function seedSchema4Identity(db: Database): string {
  return seedSchema3Identity(db);
}
