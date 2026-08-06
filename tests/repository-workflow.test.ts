import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Database } from "bun:sqlite";
import { hashPassword } from "../src/lib/server/password";
import { blockTask, buildImageUrl, createCategoryAlias, createGroupType, createImportSource, createRelationType, createUser, importMetadataDocuments, listAdminTaskSummaries, listAdminUsers, listCategories, listCategoryAliases, listGroupTypes, listRelationTypes, persistImportedAnnotationSnapshot, retrieveImportSnapshotById, returnTaskToProgress, reviewTask, submitTask, unblockTask, updateCategory, updateCategoryAlias, updateGroupType, updateImportSource, updateRelationType, updateTaskAssignee, upsertSetting, updateUserProfile } from "../src/lib/server/repositories";
import type { CurrentUser } from "../src/lib/types/domain";

let db: Database;
const admin: CurrentUser = { id: "admin-user", loginId: "admin", displayName: "Admin", role: "admin", locale: "ja" };
const annotator: CurrentUser = { id: "ann-user", loginId: "ann", displayName: "Annotator", role: "annotator", locale: "ja" };

beforeEach(async () => {
  db = new Database(":memory:");
  db.run("PRAGMA foreign_keys = ON");
  db.run(readFileSync("migrations/00001_initial.sql", "utf8"));
  db.run(readFileSync("migrations/00002_annotation_graph.sql", "utf8"));
  db.run(readFileSync("migrations/00003_graph_multi_types.sql", "utf8"));
  db.run(readFileSync("migrations/00004_mutable_task_graph.sql", "utf8"));
  db.run(readFileSync("migrations/00005_sequential_task_page_order.sql", "utf8"));
  db.run(readFileSync("migrations/00006_user_activity_logs.sql", "utf8"));
  const now = new Date().toISOString();
  const passwordHash = await hashPassword("password");
  db.query(`INSERT INTO users (id, login_id, display_name, role, locale, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, 'ja', ?, ?, ?)`).run(admin.id, admin.loginId, admin.displayName, admin.role, passwordHash, now, now);
  db.query(`INSERT INTO users (id, login_id, display_name, role, locale, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, 'ja', ?, ?, ?)`).run(annotator.id, annotator.loginId, annotator.displayName, annotator.role, passwordHash, now, now);
  db.query(`INSERT INTO annotation_categories (id, name, color_main, color_background, color_text, sort_order, created_at, updated_at) VALUES ('cat-title', 'title', '#000000', '#ffffff', '#111111', 1, ?, ?), ('cat-paragraph', 'paragraph', '#111111', '#ffffff', '#111111', 2, ?, ?)`).run(now, now, now, now);
});

afterEach(() => {
  db.close();
});

describe("repository workflow", () => {

  it("uses the protected media endpoint for default and legacy local image settings", () => {
    expect(buildImageUrl("doc folder", "001.jpg", db)).toBe("/media/documents/doc%20folder/001.jpg");

    upsertSetting("image_base_url", "/datasets/images", admin, db);
    expect(buildImageUrl("doc folder", "001.jpg", db)).toBe("/media/documents/doc%20folder/001.jpg");
  });


  it("lets admins create users and update display names and roles", () => {
    createUser({ loginId: "reviewer", displayName: "Reviewer", role: "annotator", passwordHash: "hash" }, admin, db);
    const created = listAdminUsers(admin, db).find((user) => user.loginId === "reviewer");
    if (created === undefined) throw new Error("user was not created");

    updateUserProfile({ id: created.id, displayName: "Reviewer Admin", role: "admin" }, admin, db);

    expect(listAdminUsers(admin, db).find((user) => user.id === created.id)).toMatchObject({
      loginId: "reviewer",
      displayName: "Reviewer Admin",
      role: "admin"
    });
    expect(() => updateUserProfile({ id: created.id, displayName: "Blocked", role: "annotator" }, annotator, db)).toThrow();
  });

  it("updates category metadata and rejects non-admin category edits", () => {
    updateCategory({ id: "cat-title", name: "headline", colorMain: "#123456", descriptionMarkdown: "Used for main headings.", sortOrder: 30, isSelectable: false }, admin, db);

    const category = listCategories(db).find((item) => item.id === "cat-title");
    expect(category).toMatchObject({
      name: "headline",
      colorMain: "#123456",
      descriptionMarkdown: "Used for main headings.",
      sortOrder: 30,
      isSelectable: false
    });
    expect(() => updateCategory({ id: "cat-title", name: "blocked", colorMain: "#000000", descriptionMarkdown: "", sortOrder: 1, isSelectable: true }, annotator, db)).toThrow();
  });


  it("updates category alias metadata, member order, and selectable state", () => {
    createCategoryAlias({ name: "textAlias", descriptionMarkdown: "old", categoryIds: ["cat-title"] }, admin, db);
    const aliasId = listCategoryAliases(db)[0]?.id;
    if (aliasId === undefined) throw new Error("category alias was not created");

    updateCategoryAlias({ id: aliasId, name: "layoutAlias", descriptionMarkdown: "new description", categoryIds: ["cat-paragraph", "cat-title"], sortOrder: 40, isSelectable: false }, admin, db);

    expect(listCategoryAliases(db)[0]).toMatchObject({
      id: aliasId,
      name: "layoutAlias",
      descriptionMarkdown: "new description",
      categoryIds: ["cat-paragraph", "cat-title"],
      sortOrder: 40,
      isSelectable: false
    });
    expect(() => updateCategoryAlias({ id: aliasId, name: "blocked", descriptionMarkdown: "", categoryIds: ["cat-title"], sortOrder: 10, isSelectable: true }, annotator, db)).toThrow();
  });


  it("updates import sources and replaces page snapshots per source", () => {
    importMetadataDocuments([{ folderName: "doc-import", title: "Import Document", creator: "", repository: "", collectionName: "", documentType: "", thumbnailFileName: "001.jpg", pages: [{ fileName: "001.jpg", pageOrder: 1, width: 1000, height: 2000 }] }], admin, db);
    createImportSource({ name: "Initial source", parserType: "box_json", description: "old" }, admin, db);
    const source = db.query<{ id: string }, []>("SELECT id FROM annotation_import_sources WHERE name = 'Initial source'").get();
    const page = db.query<{ id: string }, []>("SELECT id FROM document_pages WHERE file_name = '001.jpg'").get();
    if (source === null || page === null) throw new Error("fixture was not created");

    updateImportSource({ id: source.id, name: "Updated source", parserType: "saved_payload", description: "new" }, admin, db);
    expect(db.query<{ name: string; parser_type: string; description: string }, [string]>("SELECT name, parser_type, description FROM annotation_import_sources WHERE id = ?").get(source.id)).toMatchObject({ name: "Updated source", parser_type: "saved_payload", description: "new" });
    expect(() => updateImportSource({ id: source.id, name: "Blocked", parserType: "box_json", description: "" }, annotator, db)).toThrow();

    upsertSetting("image_base_url", "https://cdn.example.test/images", admin, db);
    upsertSetting("image_path_template", "{documentFolder}/pages/{pageFileName}", admin, db);
    const first = persistImportedAnnotationSnapshot({ importSourceId: source.id, documentPageId: page.id, sourceFilePath: "first.json", rawPayload: { annotations: { boxes: [{ boxId: "b1", xyxyNormalized: [0.1, 0.1, 0.2, 0.2], categoryIds: ["cat-title"] }] }, metadata: { imageWidth: 1000, imageHeight: 2000 } } }, admin, db);
    const storedPayload = db.query<{ payload_json: string }, [string]>("SELECT payload_json FROM annotation_import_snapshots WHERE id = ?").get(first.id);
    if (storedPayload === null) throw new Error("snapshot payload was not stored");
    expect(JSON.parse(storedPayload.payload_json)).not.toHaveProperty("imageUrl");
    upsertSetting("image_base_url", "https://assets.example.test/current", admin, db);
    expect(retrieveImportSnapshotById(first.id, db).document.imageUrl).toBe("https://assets.example.test/current/doc-import/pages/001.jpg");

    const second = persistImportedAnnotationSnapshot({ importSourceId: source.id, documentPageId: page.id, sourceFilePath: "second.json", rawPayload: { annotations: { boxes: [{ boxId: "b2", xyxyNormalized: [0.3, 0.3, 0.4, 0.4], categoryIds: ["cat-paragraph"] }] }, metadata: { imageWidth: 1000, imageHeight: 2000 } } }, admin, db);

    expect(second.id).toBe(first.id);
    expect(second.sourceFilePath).toBe("second.json");
    expect(second.document.boxes.map((box) => box.boxId)).toEqual(["b2"]);
    expect(db.query<{ count: number }, []>("SELECT COUNT(*) AS count FROM annotation_import_snapshots").get()?.count).toBe(1);
  });

  it("resolves imported category names and creates unknown categories as non-selectable", () => {
    importMetadataDocuments([{ folderName: "doc-category-import", title: "Category Import Document", creator: "", repository: "", collectionName: "", documentType: "", thumbnailFileName: "001.jpg", pages: [{ fileName: "001.jpg", pageOrder: 1, width: 1000, height: 2000 }] }], admin, db);
    const page = db.query<{ id: string }, []>("SELECT id FROM document_pages WHERE file_name = '001.jpg'").get();
    if (page === null) throw new Error("document page was not imported");
    createImportSource({ name: "Category source", parserType: "box_json", description: "" }, admin, db);
    const source = db.query<{ id: string }, []>("SELECT id FROM annotation_import_sources WHERE name = 'Category source'").get();
    if (source === null) throw new Error("import source was not created");

    const snapshot = persistImportedAnnotationSnapshot({ importSourceId: source.id, documentPageId: page.id, sourceFilePath: "001.json", rawPayload: { boxes: [{ boxId: "b1", xyxyNormalized: [0.1, 0.1, 0.2, 0.2], categoryIds: ["title", "mystery"] }] } }, admin, db);

    expect(snapshot.document.boxes[0]?.categoryIds).toEqual(["cat-title", "mystery"]);
    expect(db.query<{ id: string; name: string; is_selectable: number }, [string]>("SELECT id, name, is_selectable FROM annotation_categories WHERE id = ?").get("mystery")).toMatchObject({ id: "mystery", name: "mystery", is_selectable: 0 });
    expect(listCategories(db).find((category) => category.id === "mystery")?.isSelectable).toBe(false);
  });

  it("creates complex and empty import categories as non-selectable placeholders", () => {
    importMetadataDocuments([{ folderName: "doc-placeholder-import", title: "Placeholder Import Document", creator: "", repository: "", collectionName: "", documentType: "", thumbnailFileName: "001.jpg", pages: [{ fileName: "001.jpg", pageOrder: 1, width: 1000, height: 2000 }] }], admin, db);
    const page = db.query<{ id: string }, []>("SELECT id FROM document_pages WHERE file_name = '001.jpg'").get();
    if (page === null) throw new Error("document page was not imported");
    createImportSource({ name: "Placeholder source", parserType: "box_json", description: "" }, admin, db);
    const source = db.query<{ id: string }, []>("SELECT id FROM annotation_import_sources WHERE name = 'Placeholder source'").get();
    if (source === null) throw new Error("import source was not created");

    const snapshot = persistImportedAnnotationSnapshot({ importSourceId: source.id, documentPageId: page.id, sourceFilePath: "001.json", rawPayload: { boxes: [{ boxId: "b1", xyxyNormalized: [0.1, 0.1, 0.2, 0.2], categoryIds: ["complex", ""] }] } }, admin, db);

    expect(snapshot.document.boxes[0]?.categoryIds).toEqual(["complex", "import-empty-category"]);
    expect(db.query<{ id: string; name: string; is_selectable: number }, [string]>("SELECT id, name, is_selectable FROM annotation_categories WHERE id = ?").get("complex")).toMatchObject({ id: "complex", name: "complex", is_selectable: 0 });
    expect(db.query<{ id: string; name: string; is_selectable: number }, [string]>("SELECT id, name, is_selectable FROM annotation_categories WHERE id = ?").get("import-empty-category")).toMatchObject({ id: "import-empty-category", name: "empty", is_selectable: 0 });
    expect(listCategories(db).filter((category) => ["complex", "import-empty-category"].includes(category.id)).map((category) => category.isSelectable)).toEqual([false, false]);
  });

  it("lists admin task summaries by filters and updates assignees", async () => {
    const reviewer: CurrentUser = { id: "reviewer-user", loginId: "reviewer", displayName: "Reviewer", role: "annotator", locale: "ja" };
    const now = new Date().toISOString();
    const passwordHash = await hashPassword("password");
    db.query(`INSERT INTO users (id, login_id, display_name, role, locale, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, 'ja', ?, ?, ?)`).run(reviewer.id, reviewer.loginId, reviewer.displayName, reviewer.role, passwordHash, now, now);
    importMetadataDocuments([
      { folderName: "doc-a", title: "Document Alpha", creator: "", repository: "", collectionName: "", documentType: "", thumbnailFileName: "001.jpg", pages: [{ fileName: "001.jpg", pageOrder: 1, width: 1000, height: 2000 }, { fileName: "002.jpg", pageOrder: 2, width: 1000, height: 2000 }] },
      { folderName: "doc-b", title: "Document Beta", creator: "", repository: "", collectionName: "", documentType: "", thumbnailFileName: "001.jpg", pages: [{ fileName: "001.jpg", pageOrder: 1, width: 800, height: 1200 }] }
    ], admin, db);
    const docA = db.query<{ id: string }, []>("SELECT id FROM documents WHERE folder_name = 'doc-a'").get();
    const docB = db.query<{ id: string }, []>("SELECT id FROM documents WHERE folder_name = 'doc-b'").get();
    if (docA === null || docB === null) throw new Error("documents were not imported");
    db.query(`INSERT INTO annotation_tasks (id, document_id, assignee_user_id, workflow_status, note, created_at, updated_at) VALUES ('task-a', ?, ?, 'in_progress', 'alpha note', ?, ?), ('task-b', ?, ?, 'pending', 'beta note', ?, ?)`).run(docA.id, annotator.id, now, now, docB.id, reviewer.id, now, now);
    const pagesA = db.query<{ id: string; page_order: number }, [string]>("SELECT id, page_order FROM document_pages WHERE document_id = ? ORDER BY page_order").all(docA.id);
    const insertTaskPage = db.query("INSERT INTO annotation_task_pages (id, task_id, document_page_id, task_page_order, last_saved_at, created_at) VALUES (?, ?, ?, ?, ?, ?)");
    insertTaskPage.run("task-page-a-1", "task-a", pagesA[0]?.id, 1, now, now);
    insertTaskPage.run("task-page-a-2", "task-a", pagesA[1]?.id, 2, null, now);
    const pageB = db.query<{ id: string }, [string]>("SELECT id FROM document_pages WHERE document_id = ?").get(docB.id);
    if (pageB === null) throw new Error("document page was not imported");
    insertTaskPage.run("task-page-b-1", "task-b", pageB.id, 1, null, now);

    const filtered = listAdminTaskSummaries({ workflowStatus: "in_progress", assigneeUserId: annotator.id, documentId: docA.id, query: "Alpha" }, admin, db);

    expect(filtered).toHaveLength(1);
    expect(filtered[0]).toMatchObject({ id: "task-a", totalPageCount: 2, savedPageCount: 1, assigneeUserId: annotator.id });
    expect(() => listAdminTaskSummaries({ workflowStatus: "all", assigneeUserId: "all", documentId: "all", query: "" }, annotator, db)).toThrow();

    updateTaskAssignee({ taskId: "task-a", assigneeUserId: reviewer.id }, admin, db);

    expect(listAdminTaskSummaries({ workflowStatus: "all", assigneeUserId: reviewer.id, documentId: "all", query: "" }, admin, db).map((task) => task.id)).toContain("task-a");
    expect(() => updateTaskAssignee({ taskId: "task-a", assigneeUserId: annotator.id }, annotator, db)).toThrow();
  });

  it("blocks only pending and in_progress tasks, then restores the previous status when unblocked", () => {
    importMetadataDocuments([{ folderName: "doc-block", title: "Block Document", creator: "", repository: "", collectionName: "", documentType: "", thumbnailFileName: "001.jpg", pages: [{ fileName: "001.jpg", pageOrder: 1, width: 1000, height: 2000 }] }], admin, db);
    const document = db.query<{ id: string }, []>("SELECT id FROM documents WHERE folder_name = 'doc-block'").get();
    if (document === null) throw new Error("document was not imported");
    const now = new Date().toISOString();
    db.query(`INSERT INTO annotation_tasks (id, document_id, assignee_user_id, workflow_status, created_at, updated_at) VALUES ('task-pending', ?, ?, 'pending', ?, ?), ('task-progress', ?, ?, 'in_progress', ?, ?), ('task-submitted', ?, ?, 'submitted', ?, ?), ('task-reviewed', ?, ?, 'reviewed', ?, ?)`).run(document.id, annotator.id, now, now, document.id, annotator.id, now, now, document.id, annotator.id, now, now, document.id, annotator.id, now, now);

    blockTask({ taskId: "task-pending", body: "waiting for source review" }, admin, db);

    expect(db.query<{ workflow_status: string; blocked_from_status: string | null }, [string]>("SELECT workflow_status, blocked_from_status FROM annotation_tasks WHERE id = ?").get("task-pending")).toMatchObject({ workflow_status: "blocked", blocked_from_status: "pending" });
    const blockOperation = retrieveLatestWorkflowEvent("task-pending", db);
    expect(blockOperation).toMatchObject({ code: "task.blocked", taskId: "task-pending", beforeStatus: "pending", afterStatus: "blocked" });
    expect(db.query<{ comment_type: string; body: string }, []>("SELECT comment_type, body FROM task_comments WHERE task_id = 'task-pending'").get()).toMatchObject({ comment_type: "blocked", body: "waiting for source review" });

    unblockTask("task-pending", admin, db);

    expect(db.query<{ workflow_status: string; blocked_from_status: string | null }, [string]>("SELECT workflow_status, blocked_from_status FROM annotation_tasks WHERE id = ?").get("task-pending")).toMatchObject({ workflow_status: "pending", blocked_from_status: null });
    expect(retrieveLatestWorkflowEvent("task-pending", db)).toMatchObject({ code: "task.unblocked", taskId: "task-pending", beforeStatus: "blocked", afterStatus: "pending" });

    blockTask({ taskId: "task-progress", body: "" }, admin, db);
    unblockTask("task-progress", admin, db);

    expect(db.query<{ workflow_status: string; blocked_from_status: string | null }, [string]>("SELECT workflow_status, blocked_from_status FROM annotation_tasks WHERE id = ?").get("task-progress")).toMatchObject({ workflow_status: "in_progress", blocked_from_status: null });
    expect(() => blockTask({ taskId: "task-submitted", body: "not allowed" }, admin, db)).toThrow();
    expect(() => blockTask({ taskId: "task-reviewed", body: "not allowed" }, admin, db)).toThrow();
    expect(db.query<{ count: number }, []>("SELECT COUNT(*) AS count FROM task_workflow_events WHERE task_id IN ('task-submitted', 'task-reviewed')").get()?.count).toBe(0);
  });


  it("creates and updates graph type metadata", () => {
    createRelationType({ name: "reads", colorMain: "#0f766e", descriptionMarkdown: "Relation description" }, admin, db);
    createGroupType({ name: "article", colorMain: "#2563eb", descriptionMarkdown: "Group description" }, admin, db);
    const relationType = listRelationTypes(db)[0];
    const groupType = listGroupTypes(db)[0];
    if (relationType === undefined || groupType === undefined) throw new Error("graph types were not created");

    updateRelationType({ id: relationType.id, name: "points to", colorMain: "#14b8a6", descriptionMarkdown: "new", sortOrder: 30, isSelectable: false }, admin, db);
    updateGroupType({ id: groupType.id, name: "section", colorMain: "#1d4ed8", descriptionMarkdown: "new group", sortOrder: 40, isSelectable: false }, admin, db);

    expect(listRelationTypes(db)[0]).toMatchObject({ id: relationType.id, name: "points to", isSelectable: false });
    expect(listGroupTypes(db)[0]).toMatchObject({ id: groupType.id, name: "section", isSelectable: false });
  });

});
function retrieveLatestWorkflowEvent(dbTaskId: string, db: Database): { code: string; taskId: string; beforeStatus: string; afterStatus: string } {
  const row = db.query<{ event_code: string; task_id: string; before_status: string; after_status: string }, [string]>("SELECT event_code, task_id, before_status, after_status FROM task_workflow_events WHERE task_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1").get(dbTaskId);
  if (row === null) throw new Error("workflow event was not saved");
  return { code: row.event_code, taskId: row.task_id, beforeStatus: row.before_status, afterStatus: row.after_status };
}
