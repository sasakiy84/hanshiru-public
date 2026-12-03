import { existsSync, writeFileSync } from "node:fs";
import { dirname, basename, join } from "node:path";
import type { Database } from "bun:sqlite";
import { getDatabase, getDatabasePath, listMigrationFiles, type MigrationFile } from "../src/lib/server/db";

type AppliedMigration = {
  version: number;
  name: string;
  checksum: string;
};

export type MigrationOptions = {
  dryRun?: boolean;
  status?: boolean;
  forceChecksum?: boolean;
  reason?: string | null;
  migrationDirectory?: string;
};

export async function migrateDatabase(options: MigrationOptions = {}): Promise<void> {
  const db = getDatabase({ checkSchemaVersion: false });
  const migrations = await listMigrationFiles(options.migrationDirectory);
  const hasSchemaMigrations =
    db.query<{ name: string }, [string]>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get("schema_migrations") !== null;
  const existingTables = db.query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all();
  // 既存 table があるのに履歴 table がない DB は初期化済みか判定できないため、自動 migration を拒否する。
  if (!hasSchemaMigrations && existingTables.length > 0) {
    throw new Error("existing tables were found, but schema_migrations is missing. Refusing to migrate this database.");
  }
  const appliedRows = hasSchemaMigrations
    ? db.query<AppliedMigration, []>("SELECT version, name, checksum FROM schema_migrations ORDER BY version").all()
    : [];
  const appliedVersion = Math.max(0, ...appliedRows.map((row) => row.version));
  const baselineVersion = migrations[0]?.version ?? 0;
  if (appliedVersion > 0 && appliedVersion < baselineVersion) {
    throw new Error(`DB schema ${appliedVersion} is no longer supported; use a schema ${baselineVersion} or newer database.`);
  }
  const appliedByVersion = new Map(appliedRows.map((row: AppliedMigration) => [row.version, row]));

  if (options.status) {
    printStatus(migrations, appliedByVersion);
    return;
  }

  const mismatches = migrations.filter((migration: MigrationFile) => {
    const applied = appliedByVersion.get(migration.version);
    return applied !== undefined && applied.checksum !== migration.checksum;
  });

  if (mismatches.length > 0 && !options.forceChecksum) {
    throw new Error(mismatches.map((migration) => `checksum mismatch: ${migration.path}`).join("\n"));
  }

  // 適用済み migration の checksum 更新は、手元 DB の復旧や履歴補正用なので理由を必須にする。
  if (options.forceChecksum) {
    if (options.reason === undefined || options.reason === null || options.reason.trim() === "") {
      throw new Error("--force-checksum requires --reason.");
    }
    for (const migration of mismatches) {
      db.query("UPDATE schema_migrations SET checksum = ?, checksum_updated_at = ?, checksum_update_reason = ? WHERE version = ?").run(
        migration.checksum,
        new Date().toISOString(),
        options.reason,
        migration.version
      );
      console.log(`checksum updated: ${migration.path}`);
    }
    return;
  }

  const pending = migrations.filter((migration: MigrationFile) => !appliedByVersion.has(migration.version));
  if (options.dryRun) {
    console.log(pending.length === 0 ? "no pending migrations" : "pending migrations:");
    for (const migration of pending) {
      console.log(`${migration.version} ${migration.name}`);
    }
    console.log(pending.length > 0 && shouldBackup() ? "backup: will be created" : "backup: not required");
    return;
  }

  if (pending.length > 0 && shouldBackup()) {
    createBackup(db);
  }

  for (const migration of pending) {
    console.log(`applying ${migration.path}`);
    db.run(migration.sql);
    db.query("INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (?, ?, ?, ?)").run(
      migration.version,
      migration.name,
      migration.checksum,
      new Date().toISOString()
    );
  }

  if (pending.length === 0) {
    console.log("no pending migrations");
  }
}

function parseOptions(args: string[]): MigrationOptions {
  // migration CLI の boolean flag と reason 引数を、後続処理が分岐しやすい形にまとめる。
  const reasonIndex = args.indexOf("--reason");
  return {
    dryRun: args.includes("--dry-run"),
    status: args.includes("--status"),
    forceChecksum: args.includes("--force-checksum"),
    reason: reasonIndex === -1 ? null : args[reasonIndex + 1] ?? null
  };
}

function printStatus(migrations: MigrationFile[], appliedByVersion: Map<number, AppliedMigration>): void {
  // migration ファイルごとに未適用、適用済み、checksum 不一致を表示する。DB は更新しない。
  for (const migration of migrations) {
    const applied = appliedByVersion.get(migration.version);
    if (applied === undefined) {
      console.log(`pending ${migration.version} ${migration.name}`);
      continue;
    }
    console.log(`${applied.checksum === migration.checksum ? "applied" : "mismatch"} ${migration.version} ${migration.name}`);
  }
}

function shouldBackup(): boolean {
  return process.env.NODE_ENV === "production" || process.env.NODE_ENV === "staging" || process.env.DB_MIGRATION_BACKUP === "1";
}

function createBackup(sourceDb: Database): void {
  // production/staging の migration 前に現在の SQLite を同じ directory へ timestamp 付きで退避する。
  const source = getDatabasePath();
  if (!existsSync(source)) {
    return;
  }
  const timestamp = new Date().toISOString().replaceAll(/[-:TZ.]/g, "").slice(0, 14);
  const backupPath = join(dirname(source), `${basename(source)}.backup-${timestamp}.sqlite`);
  writeFileSync(backupPath, sourceDb.serialize());
  console.log(`backup created: ${backupPath}`);
}

if (import.meta.main) {
  try {
    await migrateDatabase(parseOptions(process.argv.slice(2)));
  } catch (caught) {
    console.error(caught instanceof Error ? caught.message : caught);
    process.exitCode = 1;
  }
}
