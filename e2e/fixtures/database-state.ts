import type { Database } from "bun:sqlite";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getDatabase, getDatabasePath } from "../../src/lib/server/db";
import { seedDefaultCategories } from "../../scripts/seed-categories";
import { insertPlaywrightTestData } from "./database-seed";

const playwrightDatabasePath = fileURLToPath(
  new URL("../../data/playwright.sqlite", import.meta.url),
);

/**
 * 認証 setup が作った user と session を保ち、各 browser test のデータを同じ baseline に戻す。
 */
export async function resetPlaywrightTestData(
  db: Database = getDatabase(),
): Promise<void> {
  assertPlaywrightDatabasePath();
  clearPlaywrightDatabaseData(db, new Set(["users", "sessions"]));
  seedDefaultCategories(db);
  await insertPlaywrightTestData({ db });
}

/** Playwright 専用 DB の schema 以外を初期化する。 */
export function clearPlaywrightDatabaseData(
  db: Database,
  preservedTables: ReadonlySet<string> = new Set(),
): void {
  assertPlaywrightDatabasePath();
  // 直前の画面操作による書き込みが完了してから、テストデータを初期化する。
  db.run("PRAGMA busy_timeout = 5000");
  const tables = db
    .query<{ name: string }, []>(
      `SELECT name
       FROM sqlite_master
       WHERE type = 'table'
         AND name NOT LIKE 'sqlite_%'
         AND name <> 'schema_migrations'
       ORDER BY name`,
    )
    .all()
    .filter(({ name }) => !preservedTables.has(name));

  db.run("PRAGMA foreign_keys = OFF");
  let transactionStarted = false;
  try {
    db.run("BEGIN IMMEDIATE");
    transactionStarted = true;
    for (const { name } of tables) {
      const quotedTableName = `"${name.replaceAll('"', '""')}"`;
      db.run(`DELETE FROM ${quotedTableName}`);
    }
    db.run("COMMIT");
    transactionStarted = false;
  } catch (caught) {
    if (transactionStarted) db.run("ROLLBACK");
    throw caught;
  } finally {
    db.run("PRAGMA foreign_keys = ON");
  }
}

/** 全tableをDELETEする処理が開発・運用DBへ向かないよう、専用DBの完全一致を要求する。 */
function assertPlaywrightDatabasePath(): void {
  const actualDatabasePath = resolve(getDatabasePath());
  if (actualDatabasePath !== playwrightDatabasePath) {
    throw new Error(
      `Refusing to reset a non-Playwright database: ${actualDatabasePath}`,
    );
  }
}
