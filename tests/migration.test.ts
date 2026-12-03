import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { describe, expect, it } from "vitest";
import { Database } from "bun:sqlite";
import { APP_SCHEMA_VERSION, assertSchemaVersion, listMigrationFiles } from "../src/lib/server/db";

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
      expect(result.stdout).toContain("applying migrations/00010_current_baseline.sql");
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

  it("does not record a failed migration and does not run later migrations", () => {
    const directory = mkdtempSync(join(tmpdir(), "hanshiru-migration-fail-"));
    const databasePath = join(directory, "app.sqlite");
    const migrationsDirectory = join(directory, "migrations");
    try {
      mkdirSync(migrationsDirectory);
      writeFileSync(join(migrationsDirectory, "00010_current_baseline.sql"), "THIS IS NOT SQL;");
      writeFileSync(join(migrationsDirectory, "00011_later.sql"), "CREATE TABLE later_migration_marker (id TEXT PRIMARY KEY);");

      const result = spawnSync("bun", [join(process.cwd(), "scripts/migrate.ts")], {
        cwd: directory,
        env: { ...process.env, DATABASE_URL: databasePath },
        encoding: "utf8"
      });

      expect(result.status).not.toBe(0);
      expect(result.stdout).toContain("applying migrations/00010_current_baseline.sql");
      expect(result.stdout).not.toContain("applying migrations/00011_later.sql");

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
      expect(appliedStatus.stdout).toContain("applied 10 current_baseline");

      const db = new Database(databasePath);
      let currentChecksum: string;
      try {
        currentChecksum = db.query<{ checksum: string }, []>("SELECT checksum FROM schema_migrations WHERE version = 10").get()?.checksum ?? "";
        db.query("UPDATE schema_migrations SET checksum = 'old-checksum' WHERE version = 10").run();
      } finally {
        db.close();
      }

      const mismatchStatus = runMigrationCommand(databasePath, ["--status"]);
      expect(mismatchStatus.status).toBe(0);
      expect(mismatchStatus.stdout).toContain("mismatch 10 current_baseline");

      const mismatch = runMigrationCommand(databasePath, []);
      expect(mismatch.status).toBe(1);
      expect(mismatch.stderr).toContain("checksum mismatch: migrations/00010_current_baseline.sql");

      const missingReason = runMigrationCommand(databasePath, ["--force-checksum"]);
      expect(missingReason.status).toBe(1);
      expect(missingReason.stderr).toContain("--force-checksum requires --reason.");

      const force = runMigrationCommand(databasePath, ["--force-checksum", "--reason", "accept comment-only migration edit"]);
      expect(force.status).toBe(0);
      expect(force.stdout).toContain("checksum updated: migrations/00010_current_baseline.sql");

      const verifiedDb = new Database(databasePath, { readonly: true });
      try {
        const row = verifiedDb.query<{ checksum: string; checksum_updated_at: string | null; checksum_update_reason: string | null }, []>("SELECT checksum, checksum_updated_at, checksum_update_reason FROM schema_migrations WHERE version = 10").get();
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

function runMigrationCommand(databasePath: string, args: string[], environment: Record<string, string> = {}): SpawnSyncReturns<string> {
  return spawnSync("bun", ["scripts/migrate.ts", ...args], { cwd: process.cwd(), env: { ...process.env, DATABASE_URL: databasePath, ...environment }, encoding: "utf8" });
}

function seedCurrentData(db: Database): void {
  const now = new Date().toISOString();
  db.query("INSERT INTO users (id, login_id, display_name, role, password_hash, created_at, updated_at) VALUES ('u', 'u', 'User', 'admin', 'hash', ?, ?)").run(now, now);
  db.run("INSERT INTO documents (id, folder_name, title, thumbnail_file_name, page_count) VALUES ('d', 'book', 'Book', '001.jpeg', 1)");
  db.run("INSERT INTO document_pages (id, document_id, file_name, page_order, width, height) VALUES ('p', 'd', '001.jpeg', 1, 100, 200)");
  db.query("INSERT INTO annotation_tasks (id, document_id, assignee_user_id, workflow_status, annotation_state_version, last_saved_at, created_at, updated_at) VALUES ('t', 'd', 'u', 'in_progress', 3, ?, ?, ?)").run(now, now, now);
  db.query("INSERT INTO annotation_task_pages (id, task_id, document_page_id, task_page_order, last_saved_at, created_at) VALUES ('tp', 't', 'p', 1, ?, ?)").run(now, now);
  db.run("INSERT INTO annotation_nodes (annotation_task_page_id, node_type, node_id, node_order, x1_normalized, y1_normalized, x2_normalized, y2_normalized, confidence, text) VALUES ('tp', 'box', 'box', 0, 0.1, 0.2, 0.8, 0.9, 1, 'Saved text')");
  db.query("INSERT INTO task_comments (id, task_id, annotation_task_page_id, author_user_id, comment_type, body, created_at) VALUES ('c', 't', 'tp', 'u', 'note', 'Keep this comment', ?)").run(now);
  db.query("INSERT INTO annotation_import_sources (id, name, description, directory_path, created_by_user_id, created_at, updated_at) VALUES ('source', 'Source', 'Shared JSON', '/shared/model', 'u', ?, ?)").run(now, now);
}

function tableContents(db: Database): Record<string, unknown[]> {
  const result: Record<string, unknown[]> = {};
  const tables = db.query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT IN ('schema_migrations', 'app_settings', 'annotation_import_sources') ORDER BY name").all();
  for (const { name } of tables) result[name] = db.query(`SELECT * FROM "${name.replaceAll('"', '""')}"`).all();
  return result;
}

describe("current schema baseline", () => {
  it("creates the current schema directly without obsolete annotation tables", async () => {
    const db = new Database(":memory:");
    try {
      db.run("PRAGMA foreign_keys = ON");
      for (const migration of await listMigrationFiles()) db.run(migration.sql);
      expect(db.query("SELECT name FROM sqlite_master WHERE name IN ('annotation_revisions', 'annotation_operations', 'annotation_import_snapshots', 'annotation_import_sources')").all()).toEqual([]);
      expect(db.query("SELECT graph_kind, untyped_color_main, unmatched_composite_color_main FROM annotation_graph_type_color_defaults ORDER BY graph_kind").all()).toEqual([
        { graph_kind: "group", untyped_color_main: "#64748b", unmatched_composite_color_main: "#475569" },
        { graph_kind: "relation", untyped_color_main: "#64748b", unmatched_composite_color_main: "#475569" },
      ]);
      expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
    } finally { db.close(); }
  });

  it("enforces qualified relation endpoints and current node subtypes", () => {
    const db = new Database(":memory:");
    try {
      db.run("PRAGMA foreign_keys = ON");
      db.run(readFileSync("migrations/00010_current_baseline.sql", "utf8"));
      seedCurrentData(db);
      const now = new Date().toISOString();
      db.query("INSERT INTO annotation_tasks (id, document_id, assignee_user_id, workflow_status, created_at, updated_at) VALUES ('other-task', 'd', 'u', 'pending', ?, ?)").run(now, now);
      db.query("INSERT INTO annotation_task_pages (id, task_id, document_page_id, task_page_order, created_at) VALUES ('other-page', 'other-task', 'p', 1, ?)").run(now);
      db.run("INSERT INTO annotation_nodes (annotation_task_page_id, node_type, node_id, node_order, x1_normalized, y1_normalized, x2_normalized, y2_normalized, confidence) VALUES ('other-page', 'box', 'other-box', 0, 0, 0, 0.1, 0.1, 1)");
      db.run("INSERT INTO annotation_nodes (annotation_task_page_id, node_type, node_id, node_order) VALUES ('tp', 'group', 'box', 1)");
      expect(db.query("SELECT COUNT(*) AS count FROM annotation_nodes WHERE annotation_task_page_id = 'tp' AND node_id = 'box'").get()).toEqual({ count: 2 });
      expect(() => db.run("INSERT INTO annotation_relations (task_id, relation_id, source_task_page_id, source_node_type, source_node_id, target_task_page_id, target_node_type, target_node_id, relation_type_key, relation_order) VALUES ('t', 'bad', 'tp', 'box', 'box', 'other-page', 'box', 'other-box', '', 0)")).toThrow();
      expect(() => db.run("INSERT INTO annotation_nodes (annotation_task_page_id, node_type, node_id, node_order, x1_normalized, y1_normalized, x2_normalized, y2_normalized, confidence) VALUES ('tp', 'group', 'bad-group', 2, 0, 0, 1, 1, 1)")).toThrow();
      expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
    } finally { db.close(); }
  });

  it("rejects older schemas without modifying their data", () => {
    const directory = mkdtempSync(join(tmpdir(), "hanshiru-baseline-unsupported-"));
    const path = join(directory, "app.sqlite");
    try {
      const db = new Database(path);
      db.run("CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, checksum TEXT NOT NULL, applied_at TEXT NOT NULL)");
      db.run("INSERT INTO schema_migrations VALUES (9, 'unsupported', 'checksum', '2026-01-01')");
      db.run("CREATE TABLE preserved_data (id TEXT PRIMARY KEY)");
      db.run("INSERT INTO preserved_data VALUES ('retained')");
      const before = tableContents(db);
      db.close();
      const result = runMigrationCommand(path, []);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("DB schema 9 is no longer supported");
      const current = new Database(path, { readonly: true });
      try {
        expect(tableContents(current)).toEqual(before);
        expect(current.query("SELECT MAX(version) AS version FROM schema_migrations").get()).toEqual({ version: 9 });
      } finally { current.close(); }
    } finally { rmSync(directory, { recursive: true, force: true }); }
  });
});

it("upgrades schema 10 to the current schema while retaining saved annotations and leaving considerations unregistered", () => {
  const directory = mkdtempSync(join(tmpdir(), "hanshiru-root-upgrade-"));
  const path = join(directory, "app.sqlite");
  try {
    const db = new Database(path);
    db.run(readFileSync("migrations/00010_current_baseline.sql", "utf8"));
    const baseline = readFileSync("migrations/00010_current_baseline.sql");
    const hash = new Bun.CryptoHasher("sha256"); hash.update(baseline);
    db.query("INSERT INTO schema_migrations(version,name,checksum,applied_at)VALUES(10,'current_baseline',?,?)").run(hash.digest("hex"),new Date().toISOString());
    seedCurrentData(db);
    const before = tableContents(db);
    db.close();
    const result = runMigrationCommand(path, [], { DB_MIGRATION_BACKUP: "1" });
    expect(result.status, result.stderr).toBe(0);
    const migrated = new Database(path, { readonly: true });
    try {
      expect(migrated.query("SELECT name FROM sqlite_master WHERE name='annotation_import_sources'").get()).toBeNull();
      expect(tableContents(migrated)).toMatchObject(before);
      expect(migrated.query("SELECT consideration_memo, consideration_created_by_user_id, consideration_created_at FROM annotation_nodes").all()).toEqual(before.annotation_nodes.map(() => ({ consideration_memo: null, consideration_created_by_user_id: null, consideration_created_at: null })));
      expect(migrated.query("SELECT MAX(version) AS version FROM schema_migrations").get()).toEqual({ version: APP_SCHEMA_VERSION });
      expect(migrated.query("PRAGMA foreign_key_check").all()).toEqual([]);
    } finally { migrated.close(); }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
