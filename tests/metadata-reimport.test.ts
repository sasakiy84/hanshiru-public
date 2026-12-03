import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { importMetadataDocuments, previewMetadataImport, listDocumentPages, retrieveDocumentByFolder } from "../src/lib/server/repositories/documents";
import { createAnnotationTask, listTaskPages } from "../src/lib/server/repositories/tasks";
import { parseDocumentListPayload, parseMetadataDocumentFromPayload } from "../src/lib/server/metadata-import";
import { MetadataImportError, MetadataImportConflictError } from "../src/lib/server/metadata-errors";
import { createMigratedTestDatabase, type MigratedTestDatabase } from "./helpers/test-database";
import type { CurrentUser, MetadataDocumentInput } from "../src/lib/types/domain";

let fixture: MigratedTestDatabase;
const admin: CurrentUser = { id: "admin", loginId: "admin", displayName: "Admin", role: "admin", locale: "ja" };
beforeEach(() => {
  fixture = createMigratedTestDatabase("hanshiru-metadata-reimport-");
  const now = new Date().toISOString();
  fixture.db.query("INSERT INTO users (id,login_id,display_name,role,password_hash,created_at,updated_at) VALUES ('admin','admin','Admin','admin','hash',?,?)").run(now, now);
});
afterEach(() => fixture.cleanup());
function document(fileNames: string[]): MetadataDocumentInput {
  return parseMetadataDocumentFromPayload("book", {}, { pages: fileNames.map((fileName, index) => ({ fileName, pageOrder: index + 1 })) });
}
function createTask(documentId: string, endPage: number): string | null {
  return createAnnotationTask({ documentId, assigneeUserId: admin.id, startPage: 1, endPage, dueAt: null, note: "" }, admin, fixture.db);
}

describe("metadata re-import", () => {
  it("does not copy supplied metadata dimensions into a newly imported page", () => {
    const input = document(["1.png"]);
    input.pages[0].width = 999;
    input.pages[0].height = 888;
    importMetadataDocuments([input], admin, fixture.db);
    const saved = retrieveDocumentByFolder("book", fixture.db);
    if (saved === null) throw new Error("Document was not imported");
    expect(listDocumentPages(saved.id, fixture.db)).toMatchObject([{ width: null, height: null }]);
  });

  it("retains omitted pages and their IDs, keeps existing tasks valid and permits new tasks", () => {
    importMetadataDocuments([document(["1.png", "2.png"])], admin, fixture.db);
    const before = retrieveDocumentByFolder("book", fixture.db);
    if (before === null) throw new Error("Document was not imported");
    const pages = listDocumentPages(before.id, fixture.db);
    const taskId = createTask(before.id, 2);
    if (taskId === null) throw new Error("Task was not created");
    const taskPages = listTaskPages(taskId, admin, fixture.db);
    expect(importMetadataDocuments([document(["1.png"])], admin, fixture.db)).toEqual({ documentCount: 1, pageCount: 1 });
    expect(retrieveDocumentByFolder("book", fixture.db)).toMatchObject({ id: before.id, pageCount: 2 });
    expect(listDocumentPages(before.id, fixture.db)).toEqual(pages);
    expect(listTaskPages(taskId, admin, fixture.db)).toEqual(taskPages);
    expect(createTask(before.id, 2)).not.toBeNull();
  });

  it("counts new and retained pages when only new pages are imported", () => {
    importMetadataDocuments([document(["1.png", "2.png"])], admin, fixture.db);
    importMetadataDocuments([document(["3.png"])], admin, fixture.db);
    const saved = retrieveDocumentByFolder("book", fixture.db);
    if (saved === null) throw new Error("Document was not imported");
    expect(saved.pageCount).toBe(3);
    expect(listDocumentPages(saved.id, fixture.db)).toHaveLength(3);
    expect(createTask(saved.id, 3)).not.toBeNull();
  });

  it("keeps page identities and counts on repeated identical imports", () => {
    const input = document(["1.png", "2.png"]);
    importMetadataDocuments([input], admin, fixture.db);
    const saved = retrieveDocumentByFolder("book", fixture.db);
    if (saved === null) throw new Error("Document was not imported");
    const pages = listDocumentPages(saved.id, fixture.db);
    importMetadataDocuments([input], admin, fixture.db);
    expect(listDocumentPages(saved.id, fixture.db)).toEqual(pages);
    expect(retrieveDocumentByFolder("book", fixture.db)?.pageCount).toBe(2);
  });

  it("rejects duplicate page file names at the parser boundary", () => {
    expect(() => document(["1.png", "1.png"])).toThrow(MetadataImportError);
    expect(() => document(["1.png", " 1.png "])).toThrow(MetadataImportError);
  });

  it("rejects duplicate document folders at the parser boundary", () => {
    expect(() => parseDocumentListPayload({ documents: [{ folderName: "book" }, { folderName: " book " }] })).toThrow(MetadataImportError);
  });

  it("rejects duplicate pages at the repository boundary before writing any document", () => {
    const invalid = document(["1.png"]);
    invalid.pages.push({ ...invalid.pages[0] });
    expect(() => importMetadataDocuments([{ ...document(["first.png"]), folderName: "first" }, invalid], admin, fixture.db)).toThrow(MetadataImportError);
    expect(fixture.db.query("SELECT id FROM documents").all()).toEqual([]);
    expect(fixture.db.query("SELECT id FROM document_pages").all()).toEqual([]);
  });

  it("rejects duplicate document folders at the repository boundary", () => {
    const input = document(["1.png"]);
    expect(() => importMetadataDocuments([input, input], admin, fixture.db)).toThrow(MetadataImportError);
    expect(fixture.db.query("SELECT id FROM documents").all()).toEqual([]);
  });
});


describe("metadata import confirmation", () => {
  it("previews differences without changing any stored data", () => {
    importMetadataDocuments([document(["1.png", "2.png"])], admin, fixture.db);
    const input = document(["1.png", "3.png"]);
    input.title = "Updated title";
    input.pages[0].pageOrder = 3;
    const before = fixture.db.query("SELECT total_changes() AS changes").get();
    const preview = previewMetadataImport([input], admin, fixture.db);
    expect(preview.counts).toEqual({ documents: { added: 0, updated: 1, unchanged: 0, retained: 0 }, pages: { added: 1, updated: 1, unchanged: 0, retained: 1 } });
    expect(preview.documents[0].fields).toContainEqual({ field: "title", before: "book", after: "Updated title" });
    expect(fixture.db.query("SELECT total_changes() AS changes").get()).toEqual(before);
  });

  it("rejects a stale preview before changing any document", () => {
    importMetadataDocuments([document(["1.png"])], admin, fixture.db);
    const input = document(["1.png", "2.png"]);
    input.title = "Reviewed title";
    const first = { ...document(["first.png"]), folderName: "new" };
    const preview = previewMetadataImport([first, input], admin, fixture.db);
    fixture.db.query("UPDATE documents SET title='Changed by another import' WHERE folder_name='book'").run();
    expect(() => importMetadataDocuments([first, input], admin, fixture.db, preview.fingerprint)).toThrow(MetadataImportConflictError);
    expect(fixture.db.query("SELECT folder_name,title FROM documents").all()).toEqual([{ folder_name: "book", title: "Changed by another import" }]);
    expect(fixture.db.query("SELECT COUNT(*) AS count FROM document_pages").get()).toEqual({ count: 1 });
  });

  it("preserves concurrently measured dimensions when applying reviewed metadata", () => {
    const input = document(["1.png"]);
    importMetadataDocuments([input], admin, fixture.db);
    const saved = retrieveDocumentByFolder("book", fixture.db);
    if (saved === null) throw new Error("Document missing");
    const pageId = listDocumentPages(saved.id, fixture.db)[0].id;
    input.title = "Reviewed title";
    const preview = previewMetadataImport([input], admin, fixture.db);
    fixture.db.query("UPDATE document_pages SET width=640,height=480 WHERE id=?").run(pageId);
    expect(importMetadataDocuments([input], admin, fixture.db, preview.fingerprint)).toEqual({ documentCount: 1, pageCount: 1 });
    expect(listDocumentPages(saved.id, fixture.db)).toMatchObject([{ id: pageId, width: 640, height: 480 }]);
  });

  it("rejects a non-admin at the preview boundary", () => {
    expect(() => previewMetadataImport([document(["1.png"])], { ...admin, role: "annotator" }, fixture.db)).toThrow();
  });
});
