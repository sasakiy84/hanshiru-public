import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import { getDatabase, resetDatabaseForTest } from "../../src/lib/server/db";

export type MigratedTestDatabase = {
  directory: string;
  db: Database;
  cleanup: () => void;
};

// DATABASE_URL を一時 DB に差し替えるため、cleanup で必ず元の環境変数に戻せる形にする。
export function createMigratedTestDatabase(prefix: string): MigratedTestDatabase {
  // 一時 directory に SQLite を作り、現行 schema を作成した test 用 DB と cleanup を返す。
  const previousDatabaseUrl = process.env.DATABASE_URL;
  const directory = mkdtempSync(join(tmpdir(), prefix));
  process.env.DATABASE_URL = join(directory, "app.sqlite");
  resetDatabaseForTest();

  const db = getDatabase({ checkSchemaVersion: false });
  db.run(readFileSync("migrations/00010_current_baseline.sql", "utf8"));
  db.query("INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (10, 'current_baseline', 'test', ?)").run(new Date().toISOString());

  db.run(readFileSync("migrations/00011_annotation_source_directories.sql", "utf8"));
  db.query("INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (11, 'annotation_source_directories', 'test', ?)").run(new Date().toISOString());

  db.run(readFileSync("migrations/00012_box_considerations.sql", "utf8"));
  db.query("INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (12, 'box_considerations', 'test', ?)").run(new Date().toISOString());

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
