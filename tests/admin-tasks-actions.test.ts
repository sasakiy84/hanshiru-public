// Exercises admin task form actions through Request objects without starting an HTTP server.
import { isActionFailure } from "@sveltejs/kit";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { getDatabase } from "../src/lib/server/db";
import { actions } from "../src/routes/admin/tasks/+page.server";
import { createMigratedTestDatabase, type MigratedTestDatabase } from "./helpers/test-database";
import type { Locale } from "../src/lib/i18n/locales";
import type { CurrentUser } from "../src/lib/types/domain";

const admin: CurrentUser = { id: "admin-user", loginId: "admin", displayName: "Admin", role: "admin", locale: "ja" };

let database: MigratedTestDatabase;

beforeEach(() => {
  database = createMigratedTestDatabase("hanshiru-admin-tasks-actions-");
  const db = database.db;
  const now = new Date().toISOString();
  db.query(`INSERT INTO users (id, login_id, display_name, role, locale, password_hash, created_at, updated_at) VALUES ('admin-user', 'admin', 'Admin', 'admin', 'ja', 'hash', ?, ?), ('ann-user', 'ann', 'Annotator', 'annotator', 'ja', 'hash', ?, ?)`).run(now, now, now, now);
  db.query("INSERT INTO documents (id, folder_name, title, thumbnail_file_name, page_count) VALUES ('doc-1', 'doc', 'Document', '001.jpg', 5)").run();
  db.query("INSERT INTO document_pages (id, document_id, file_name, page_order, width, height) VALUES ('page-1', 'doc-1', '001-002.jpg', 0, 1000, 2000), ('page-2', 'doc-1', '003-004.jpg', 1, 1000, 2000), ('page-3', 'doc-1', '005-006.jpg', 3, 1000, 2000), ('page-4', 'doc-1', '007-008.jpg', 5, 1000, 2000), ('page-5', 'doc-1', '009-010.jpg', 7, 1000, 2000)").run();
});

afterEach(() => {
  database.cleanup();
});

describe("admin task form actions", () => {
  it("creates every image in a one-based range when stored page orders are not consecutive", async () => {
    const result = await runCreateAction("ja", { documentId: "doc-1", assigneeUserId: "ann-user", startPage: "1", endPage: "5", dueAt: "2026-07-01T09:30", note: "review chapter 1" });
    const db = getDatabase();

    expect(result).toEqual({ ok: true });
    expect(db.query<{ due_at: string | null; note: string }, []>("SELECT due_at, note FROM annotation_tasks").get()).toMatchObject({ due_at: "2026-07-01T09:30", note: "review chapter 1" });
    expect(db.query<{ task_page_order: number; file_name: string }, []>(`SELECT annotation_task_pages.task_page_order, document_pages.file_name FROM annotation_task_pages JOIN document_pages ON document_pages.id = annotation_task_pages.document_page_id ORDER BY annotation_task_pages.task_page_order`).all()).toEqual([
      { task_page_order: 1, file_name: "001-002.jpg" },
      { task_page_order: 2, file_name: "003-004.jpg" },
      { task_page_order: 3, file_name: "005-006.jpg" },
      { task_page_order: 4, file_name: "007-008.jpg" },
      { task_page_order: 5, file_name: "009-010.jpg" }
    ]);
  });

  it("selects an inclusive range from the middle by one-based image position", async () => {
    const result = await runCreateAction("ja", { documentId: "doc-1", assigneeUserId: "ann-user", startPage: "2", endPage: "4", dueAt: "", note: "" });

    expect(result).toEqual({ ok: true });
    expect(getDatabase().query<{ task_page_order: number; file_name: string }, []>(`SELECT annotation_task_pages.task_page_order, document_pages.file_name FROM annotation_task_pages JOIN document_pages ON document_pages.id = annotation_task_pages.document_page_id ORDER BY annotation_task_pages.task_page_order`).all()).toEqual([
      { task_page_order: 1, file_name: "003-004.jpg" },
      { task_page_order: 2, file_name: "005-006.jpg" },
      { task_page_order: 3, file_name: "007-008.jpg" }
    ]);
    expect(getDatabase().query<{ page_order: number }, []>("SELECT page_order FROM document_pages ORDER BY page_order").all()).toEqual([
      { page_order: 0 },
      { page_order: 1 },
      { page_order: 3 },
      { page_order: 5 },
      { page_order: 7 }
    ]);
  });

  it("rejects a page range that only partially fits the document", async () => {
    const result = await runCreateAction("en", { documentId: "doc-1", assigneeUserId: "ann-user", startPage: "4", endPage: "6", dueAt: "", note: "" });

    if (!isActionFailure(result)) throw new Error("task create action did not fail validation");
    expect(result.status).toBe(400);
    expect(result.data).toMatchObject({ message: messagesByLocale.en.required });
    expect(getDatabase().query<{ count: number }, []>("SELECT COUNT(*) AS count FROM annotation_tasks").get()?.count).toBe(0);
    expect(getDatabase().query<{ count: number }, []>("SELECT COUNT(*) AS count FROM annotation_task_pages").get()?.count).toBe(0);
  });

  it("rejects task creation when imported page rows do not match the document page count", async () => {
    getDatabase().query("INSERT INTO document_pages (id, document_id, file_name, page_order, width, height) VALUES ('stale-page', 'doc-1', '011-012.jpg', 11, 1000, 2000)").run();
    const result = await runCreateAction("en", { documentId: "doc-1", assigneeUserId: "ann-user", startPage: "1", endPage: "5", dueAt: "", note: "" });

    if (!isActionFailure(result)) throw new Error("task create action did not fail validation");
    expect(result.status).toBe(400);
    expect(result.data).toMatchObject({ message: messagesByLocale.en.required });
    expect(getDatabase().query<{ count: number }, []>("SELECT COUNT(*) AS count FROM annotation_tasks").get()?.count).toBe(0);
  });
});

async function runCreateAction(locale: Locale, form: Record<string, string>): Promise<unknown> {
  // task 作成 action に FormData を渡し、page 範囲や担当者の検証をブラウザなしで確認する。
  const action = actions.create;
  if (action === undefined) throw new Error("create action is not defined");
  return await action({
    request: new Request("http://example.test/admin/tasks", { method: "POST", body: new URLSearchParams(form) }),
    locals: { currentUser: admin, locale, messages: messagesByLocale[locale] },
    params: {}
  } as Parameters<typeof action>[0]);
}
