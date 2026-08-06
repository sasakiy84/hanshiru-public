// Exercises admin import source form actions through Request objects without starting an HTTP server.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { getDatabase } from "../src/lib/server/db";
import { actions } from "../src/routes/admin/import-sources/[importSourceId]/+page.server";
import { createMigratedTestDatabase, type MigratedTestDatabase } from "./helpers/test-database";
import type { Locale } from "../src/lib/i18n/locales";
import type { CurrentUser } from "../src/lib/types/domain";

const admin: CurrentUser = { id: "admin-user", loginId: "admin", displayName: "Admin", role: "admin", locale: "ja" };

let database: MigratedTestDatabase;

beforeEach(() => {
  database = createMigratedTestDatabase("hanshiru-admin-import-sources-actions-");
  const db = database.db;
  const now = new Date().toISOString();
  db.query(`INSERT INTO users (id, login_id, display_name, role, locale, password_hash, created_at, updated_at) VALUES ('admin-user', 'admin', 'Admin', 'admin', 'ja', 'hash', ?, ?)`).run(now, now);
  db.query("INSERT INTO documents (id, folder_name, title, thumbnail_file_name, page_count) VALUES ('doc-1', 'doc', 'Document', '001.jpg', 2)").run();
  db.query("INSERT INTO document_pages (id, document_id, file_name, page_order, width, height) VALUES ('page-1', 'doc-1', '001.jpg', 1, 1000, 2000), ('page-2', 'doc-1', '002.jpg', 2, 1000, 2000)").run();
  db.query(`INSERT INTO annotation_import_sources (id, name, parser_type, description, created_by_user_id, created_at, updated_at) VALUES ('source-1', 'source', 'box_json', '', 'admin-user', ?, ?)`).run(now, now);
});

afterEach(() => {
  database.cleanup();
});

describe("admin import source form actions", () => {
  it("imports annotation snapshots from a document-folder directory using the selected parser type", async () => {
    const importRoot = join(database.directory, "snapshots");
    mkdirSync(join(importRoot, "doc"), { recursive: true });
    writeFileSync(join(importRoot, "doc", "001.json"), JSON.stringify({ boxes: [{ boxId: "box-1", xyxyNormalized: [0.1, 0.1, 0.2, 0.2], categoryIds: ["title"] }] }));
    writeFileSync(join(importRoot, "doc", "missing.json"), JSON.stringify({ boxes: [] }));
    writeFileSync(join(importRoot, "doc", "002.json"), "{");

    const result = await runImportDirectoryAction("ja", { parserType: "box_json", directoryPath: importRoot });
    const db = getDatabase();

    expect(result).toMatchObject({ ok: true, message: "1件を取り込み、1件を対象外、1件が失敗しました。" });
    expect(db.query<{ count: number }, []>("SELECT COUNT(*) AS count FROM annotation_import_snapshots").get()?.count).toBe(1);
    expect(db.query<{ parser_type: string; source_file_path: string }, []>("SELECT parser_type, source_file_path FROM annotation_import_snapshots").get()).toMatchObject({ parser_type: "box_json", source_file_path: "doc/001.json" });
  });

  it("rejects an import directory request without a parser type", async () => {
    const result = await runImportDirectoryAction("en", { parserType: "", directoryPath: database.directory });

    if (!(typeof result === "object" && result !== null && "status" in result)) throw new Error("import directory action did not fail validation");
    expect(result).toMatchObject({ status: 400, data: { message: messagesByLocale.en.required } });
  });
});

async function runImportDirectoryAction(locale: Locale, form: Record<string, string>): Promise<unknown> {
  // import directory action に FormData を渡し、画面を起動せず取り込み結果を検証する。
  const action = actions.importDirectory;
  if (action === undefined) throw new Error("importDirectory action is not defined");
  return await action({
    request: new Request("http://example.test/admin/import-sources/source-1", { method: "POST", body: new URLSearchParams(form) }),
    locals: { currentUser: admin, locale, messages: messagesByLocale[locale] },
    params: { importSourceId: "source-1" }
  } as Parameters<typeof action>[0]);
}
