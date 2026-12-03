import { CategorySettingsError, retrieveCategorySettings, saveCategorySettings } from "../src/lib/server/repositories/category-settings";
import { createCategorySettingsDraft } from "../src/lib/category-settings";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Database } from "bun:sqlite";
import { hashPassword } from "../src/lib/server/password";
import { blockTask, buildImageUrl, createCategoryAlias, createGroupType, createRelationType, createUser, importMetadataDocuments, listAdminTaskSummaries, listAdminUsers, listCategories, listCategoryAliases, listGroupTypes, listRelationTypes, returnTaskToProgress, reviewTask, submitTask, unblockTask, updateGroupType, updateRelationType, updateTaskAssignee, upsertSetting, updateUserProfile } from "../src/lib/server/repositories";
import type { CurrentUser } from "../src/lib/types/domain";

let db: Database;
const admin: CurrentUser = { id: "admin-user", loginId: "admin", displayName: "Admin", role: "admin", locale: "ja" };
const annotator: CurrentUser = { id: "ann-user", loginId: "ann", displayName: "Annotator", role: "annotator", locale: "ja" };

beforeEach(async () => {
  db = new Database(":memory:");
  db.run("PRAGMA foreign_keys = ON");
  db.run(readFileSync("migrations/00010_current_baseline.sql", "utf8"));
  db.run(readFileSync("migrations/00011_annotation_source_directories.sql", "utf8"));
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

  it("uses the protected media endpoint for default local and explicit external image settings", () => {
    expect(buildImageUrl("doc folder", "001.jpg", db)).toBe("/media/documents/doc%20folder/001.jpg");

    upsertSetting("image_base_url", "https://images.example.test/pages/", admin, db);
    expect(buildImageUrl("doc folder", "001.jpg", db)).toBe("https://images.example.test/pages/doc%20folder/001.jpg");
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
    const current = retrieveCategorySettings(db);
    const draft = createCategorySettingsDraft(current.categories, current.aliases);
    draft.categories[0] = { ...draft.categories[0], name: "headline", colorMain: "#123456", descriptionMarkdown: "Used for main headings.", isSelectable: false };
    saveCategorySettings({ ...draft, baseFingerprint: current.fingerprint }, admin, db);

    const category = listCategories(db).find((item) => item.id === "cat-title");
    expect(category).toMatchObject({
      name: "headline",
      colorMain: "#123456",
      descriptionMarkdown: "Used for main headings.",
      sortOrder: 0,
      isSelectable: false
    });
    expect(() => saveCategorySettings({ ...draft, baseFingerprint: current.fingerprint }, annotator, db)).toThrow();
  });


  it("updates category alias metadata, member order, and selectable state", () => {
    createCategoryAlias({ name: "textAlias", descriptionMarkdown: "old", categoryIds: ["cat-title"] }, admin, db);
    const aliasId = listCategoryAliases(db)[0]?.id;
    if (aliasId === undefined) throw new Error("category alias was not created");

    const current = retrieveCategorySettings(db);
    const draft = createCategorySettingsDraft(current.categories, current.aliases);
    draft.aliases[0] = { ...draft.aliases[0], name: "layoutAlias", descriptionMarkdown: "new description", categoryIds: ["cat-paragraph", "cat-title"], isSelectable: false };
    saveCategorySettings({ ...draft, baseFingerprint: current.fingerprint }, admin, db);

    expect(listCategoryAliases(db)[0]).toMatchObject({
      id: aliasId,
      name: "layoutAlias",
      descriptionMarkdown: "new description",
      categoryIds: ["cat-paragraph", "cat-title"],
      sortOrder: 0,
      isSelectable: false
    });
    expect(() => saveCategorySettings({ ...draft, baseFingerprint: current.fingerprint }, annotator, db)).toThrow();
  });

  it("saves category and alias order atomically and permits exchanging unique names", () => {
    createCategoryAlias({ name: "First", descriptionMarkdown: "", categoryIds: ["cat-title"] }, admin, db);
    createCategoryAlias({ name: "Second", descriptionMarkdown: "", categoryIds: ["cat-paragraph", "cat-title"] }, admin, db);
    const current = retrieveCategorySettings(db);
    const draft = createCategorySettingsDraft(current.categories, current.aliases);
    [draft.categories[0].name, draft.categories[1].name] = [draft.categories[1].name, draft.categories[0].name];
    draft.categories.reverse();
    [draft.aliases[0].name, draft.aliases[1].name] = [draft.aliases[1].name, draft.aliases[0].name];
    draft.aliases.reverse();
    saveCategorySettings({ ...draft, baseFingerprint: current.fingerprint }, admin, db);
    const saved = retrieveCategorySettings(db);
    expect(saved.categories.map(({ id, sortOrder }) => ({ id, sortOrder }))).toEqual([
      { id: "cat-paragraph", sortOrder: 0 }, { id: "cat-title", sortOrder: 1 },
    ]);
    expect(createCategorySettingsDraft(saved.categories, saved.aliases)).toEqual(draft);
  });

  it("rejects incomplete, duplicate, malformed and unknown category references without changing settings", () => {
    createCategoryAlias({ name: "Both", descriptionMarkdown: "", categoryIds: ["cat-title"] }, admin, db);
    const current = retrieveCategorySettings(db);
    const draft = createCategorySettingsDraft(current.categories, current.aliases);
    const invalidInputs: unknown[] = [
      { ...draft, categories: draft.categories.slice(1) },
      { ...draft, categories: [draft.categories[0], draft.categories[0]] },
      { ...draft, categories: [{ ...draft.categories[0], isSelectable: "false" }, draft.categories[1]] },
      { ...draft, categories: draft.categories.map((category) => ({ ...category, name: "same" })) },
      { ...draft, aliases: [{ ...draft.aliases[0], categoryIds: ["missing"] }] },
    ];
    for (const input of invalidInputs) {
      if (typeof input !== "object" || input === null) throw new Error("Invalid fixture");
      expect(() => saveCategorySettings({ ...input, baseFingerprint: current.fingerprint }, admin, db)).toThrow(CategorySettingsError);
      expect(retrieveCategorySettings(db)).toEqual(current);
    }
  });

  it("rejects a stale settings revision while retaining the newer server changes", () => {
    const current = retrieveCategorySettings(db);
    const draft = createCategorySettingsDraft(current.categories, current.aliases);
    db.query("UPDATE annotation_categories SET description_markdown = 'Changed elsewhere' WHERE id = 'cat-title'").run();
    const latest = retrieveCategorySettings(db);
    expect(() => saveCategorySettings({ ...draft, baseFingerprint: current.fingerprint }, admin, db)).toThrow(new CategorySettingsError("conflict"));
    expect(retrieveCategorySettings(db)).toEqual(latest);
  });

  it("rolls back category names and all updates when a database write fails mid-save", () => {
    const current = retrieveCategorySettings(db);
    const draft = createCategorySettingsDraft(current.categories, current.aliases);
    draft.categories[0].name = "Changed title";
    db.run("CREATE TRIGGER fail_category_write BEFORE UPDATE OF sort_order ON annotation_categories WHEN NEW.id = 'cat-paragraph' BEGIN SELECT RAISE(ABORT, 'write failed'); END");
    expect(() => saveCategorySettings({ ...draft, baseFingerprint: current.fingerprint }, admin, db)).toThrow("write failed");
    expect(retrieveCategorySettings(db)).toEqual(current);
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
