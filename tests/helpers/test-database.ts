import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import { getDatabase, resetDatabaseForTest } from "../../src/lib/server/db";
import { validateMutableTaskGraphMigration } from "../../scripts/validate-mutable-task-graph-migration";

export type MigratedTestDatabase = {
  directory: string;
  db: Database;
  cleanup: () => void;
};

// DATABASE_URL を一時 DB に差し替えるため、cleanup で必ず元の環境変数に戻せる形にする。
export function createMigratedTestDatabase(prefix: string, schemaVersion: 3 | 4 | 5 | 6 = 6): MigratedTestDatabase {
  // 一時 directory に SQLite を作り、必要な migration を流した test 用 DB と cleanup を返す。
  const previousDatabaseUrl = process.env.DATABASE_URL;
  const directory = mkdtempSync(join(tmpdir(), prefix));
  process.env.DATABASE_URL = join(directory, "app.sqlite");
  resetDatabaseForTest();

  const db = getDatabase({ checkSchemaVersion: false });
  db.run(readFileSync("migrations/00001_initial.sql", "utf8"));
  db.run(readFileSync("migrations/00002_annotation_graph.sql", "utf8"));
  db.run(readFileSync("migrations/00003_graph_multi_types.sql", "utf8"));
  if (schemaVersion >= 4) {
    validateMutableTaskGraphMigration(db);
    db.run(readFileSync("migrations/00004_mutable_task_graph.sql", "utf8"));
  }
  if (schemaVersion >= 5) db.run(readFileSync("migrations/00005_sequential_task_page_order.sql", "utf8"));
  if (schemaVersion >= 6) db.run(readFileSync("migrations/00006_user_activity_logs.sql", "utf8"));
  const now = new Date().toISOString();
  db.query("INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (1, 'initial', 'test', ?), (2, 'annotation_graph', 'test', ?), (3, 'graph_multi_types', 'test', ?)").run(now, now, now);
  if (schemaVersion >= 4) db.query("INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (4, 'mutable_task_graph', 'test', ?)").run(now);
  if (schemaVersion >= 5) db.query("INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (5, 'sequential_task_page_order', 'test', ?)").run(now);
  if (schemaVersion >= 6) db.query("INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (6, 'user_activity_logs', 'test', ?)").run(now);

  return {
    directory,
    db,
    cleanup: () => {
      resetDatabaseForTest();
      if (previousDatabaseUrl === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = previousDatabaseUrl;
      }
      rmSync(directory, { recursive: true, force: true });
    }
  };
}
