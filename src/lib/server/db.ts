import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { Database } from "bun:sqlite";

export const APP_SCHEMA_VERSION = 12;

let database: Database | null = null;
let schemaVersionChecked = false;

export type GetDatabaseOptions = {
  checkSchemaVersion?: boolean;
};

export function getDatabase(options: GetDatabaseOptions = {}): Database {
  if (database === null) {
    const path = getDatabasePath();
    mkdirSync(dirname(path), { recursive: true });
    database = new Database(path, { create: true });
    database.run("PRAGMA foreign_keys = ON");
  }

  if (options.checkSchemaVersion !== false && !schemaVersionChecked) {
    assertSchemaVersion(database);
    schemaVersionChecked = true;
  }

  return database;
}

export function getDatabasePath(): string {
  return process.env.DATABASE_URL ?? "./data/hanshiru.sqlite";
}

export function assertSchemaVersion(db: Database): void {
  // DB に記録された最新 migration とファイル上の最新 migration を比較し、起動時の schema ずれを検出する。
  const hasSchemaMigrations = db.query<{ name: string }, [string]>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get("schema_migrations") !== null;
  if (!hasSchemaMigrations) {
    throw new Error(`DB schema is 0; run bun run db:migrate before starting schema ${APP_SCHEMA_VERSION}.`);
  }

  const row = db.query<{ version: number | null }, []>("SELECT MAX(version) AS version FROM schema_migrations").get();
  const version = row?.version ?? 0;
  if (version < APP_SCHEMA_VERSION) {
    throw new Error(`DB schema is ${version}; run bun run db:migrate before starting schema ${APP_SCHEMA_VERSION}.`);
  }
  if (version > APP_SCHEMA_VERSION) {
    throw new Error(`DB schema is ${version}; use an app version that supports schema ${version} or restore a compatible backup.`);
  }
}

export function resetDatabaseForTest(): void {
  // test ごとに singleton DB を閉じて初期化し、DATABASE_URL 差し替えを反映させる。
  database?.close();
  database = null;
  schemaVersionChecked = false;
}

export type MigrationFile = {
  version: number;
  name: string;
  path: string;
  sql: string;
  checksum: string;
};

export async function listMigrationFiles(directory = "migrations"): Promise<MigrationFile[]> {
  // migrations directory の SQL を version 順に読み、checksum 付きの migration 定義へ変換する。
  const files = readdirSync(directory)
    .filter((fileName: string) => /^\d{5}_.+\.sql$/.test(fileName))
    .sort();

  const migrations: MigrationFile[] = [];
  for (const fileName of files) {
    const path = join(directory, fileName);
    const sql = readFileSync(path, "utf8");
    const hash = new Bun.CryptoHasher("sha256");
    hash.update(sql);
    migrations.push({
      version: Number(fileName.slice(0, 5)),
      name: fileName.slice(6, -4),
      path,
      sql,
      checksum: hash.digest("hex")
    });
  }
  return migrations;
}
