import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { test as setup } from "@playwright/test";
import {
  getDatabase,
  getDatabasePath,
  resetDatabaseForTest,
} from "../src/lib/server/db";
import { hashPassword } from "../src/lib/server/password";
import { insertUserRow } from "../src/lib/server/repositories/user-sql";
import { migrateDatabase } from "../scripts/migrate";
import { seedDefaultCategories } from "../scripts/seed-categories";
import { authenticationUserTestData } from "./fixtures/authentication";
import { clearPlaywrightDatabaseData } from "./fixtures/database-state";
import { insertPlaywrightTestData } from "./fixtures/database-seed";

const migrationDirectory = fileURLToPath(
  new URL("../migrations/", import.meta.url),
);

setup("Playwright用データベースを準備する", async () => {
  const databasePath = getDatabasePath();
  const e2ePassword = process.env.PLAYWRIGHT_E2E_PASSWORD!;

  resetDatabaseForTest();
  mkdirSync(dirname(databasePath), { recursive: true });
  await migrateDatabase({ migrationDirectory });

  const db = getDatabase();
  // db への接続は singleton で維持されているため、アプリケーション起動中は同じ DB file への接続を使い回す
  // Playwright の UI mode では、 database.setup.ts を複数回実行する可能性があるため、
  // 接続中の DB file は削除せず、schema を維持したままデータだけを初期化する。
  clearPlaywrightDatabaseData(db);
  seedDefaultCategories(db);
  const now = new Date().toISOString();
  const passwordHash = await hashPassword(e2ePassword);
  insertUserRow(db, {
    id: authenticationUserTestData.id,
    loginId: authenticationUserTestData.loginId,
    displayName: authenticationUserTestData.displayName,
    role: authenticationUserTestData.role,
    locale: authenticationUserTestData.locale,
    passwordHash,
    createdAt: now,
    updatedAt: now,
  });

  await insertPlaywrightTestData({ db });
});
