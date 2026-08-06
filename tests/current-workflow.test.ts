import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { blockTask, createReviewComment, listAdminPreviewOptions, listCommentsForTaskPage, returnTaskToProgress, reviewTask, submitTask, unblockTask } from "../src/lib/server/repositories";
import { retrieveTaskEditorState, saveTaskPageState } from "../src/lib/server/repositories/task-state";
import type { CurrentUser } from "../src/lib/types/domain";
import { createMigratedTestDatabase, type MigratedTestDatabase } from "./helpers/test-database";

const admin: CurrentUser = { id: "admin", loginId: "admin", displayName: "Admin", role: "admin", locale: "ja" };
const annotator: CurrentUser = { id: "annotator", loginId: "annotator", displayName: "Annotator", role: "annotator", locale: "ja" };
let fixture: MigratedTestDatabase;

beforeEach(() => {
  fixture = createMigratedTestDatabase("hanshiru-workflow-", 6);
  const now = new Date().toISOString();
  fixture.db.query("INSERT INTO users (id, login_id, display_name, role, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, 'hash', ?, ?), (?, ?, ?, ?, 'hash', ?, ?)").run(admin.id, admin.loginId, admin.displayName, admin.role, now, now, annotator.id, annotator.loginId, annotator.displayName, annotator.role, now, now);
  fixture.db.query("INSERT INTO documents (id, folder_name, title, thumbnail_file_name, page_count) VALUES ('doc', 'doc', 'Document', '1.jpg', 2)").run();
  fixture.db.query("INSERT INTO document_pages (id, document_id, file_name, page_order, width, height) VALUES ('p1', 'doc', '1.jpg', 1, 100, 200), ('p2', 'doc', '2.jpg', 2, 100, 200)").run();
  fixture.db.query("INSERT INTO annotation_tasks (id, document_id, assignee_user_id, workflow_status, created_at, updated_at) VALUES ('task', 'doc', ?, 'pending', ?, ?)").run(annotator.id, now, now);
  fixture.db.query("INSERT INTO annotation_task_pages (id, task_id, document_page_id, task_page_order, created_at) VALUES ('tp1', 'task', 'p1', 1, ?), ('tp2', 'task', 'p2', 2, ?)").run(now, now);
});

afterEach(() => fixture.cleanup());

describe("current-state workflow repository", () => {
  it("moves pending to in_progress on the first empty save and records submit with an unsaved-page note", () => {
    savePage([]);
    submitTask("task", annotator, fixture.db);
    expect(taskStatus()).toBe("submitted");
    expect(events()).toEqual([
      { event_code: "task.submitted", before_status: "in_progress", after_status: "submitted" },
    ]);
    expect(fixture.db.query<{ body: string }, []>("SELECT body FROM task_comments WHERE task_id = 'task'").get()?.body).toBe("Submitted with 1 unsaved task page.");
  });

  it("locks the current rows while submitted/reviewed and edits the same rows after return", () => {
    savePage([{ boxId: "before", xyxyNormalized: [0.1, 0.1, 0.2, 0.2], categoryIds: [], confidence: 1, text: null }]);
    submitTask("task", annotator, fixture.db);
    expect(() => savePage([])).toThrow();
    reviewTask("task", admin, fixture.db);
    expect(() => savePage([])).toThrow();
    returnTaskToProgress({ taskId: "task", taskPageId: "tp1", body: "Move the box." }, admin, fixture.db);
    savePage([{ boxId: "after", xyxyNormalized: [0.2, 0.2, 0.3, 0.3], categoryIds: [], confidence: 1, text: null }]);
    expect(retrieveTaskEditorState("task", "tp1", annotator, fixture.db).page.boxes.map((box) => box.boxId)).toEqual(["after"]);
    expect(events().map((event) => event.event_code)).toEqual(["task.submitted", "task.reviewed", "task.returned"]);
    expect(listCommentsForTaskPage("task", "tp1", fixture.db)[0]).toMatchObject({ body: "Move the box.", taskPageId: "tp1" });
  });

  it("keeps page comments while the current annotation state changes", () => {
    createReviewComment({ taskId: "task", taskPageId: "tp1", body: "Check this page." }, admin, fixture.db);
    savePage([{ boxId: "new", xyxyNormalized: [0.1, 0.1, 0.2, 0.2], categoryIds: [], confidence: 1, text: null }]);
    expect(listCommentsForTaskPage("task", "tp1", fixture.db)[0]).toMatchObject({ body: "Check this page.", taskPageId: "tp1" });
  });

  it("blocks only editable tasks and restores their exact previous status", () => {
    blockTask({ taskId: "task", body: "Waiting." }, admin, fixture.db);
    expect(fixture.db.query<{ workflow_status: string; blocked_from_status: string }, []>("SELECT workflow_status, blocked_from_status FROM annotation_tasks WHERE id = 'task'").get()).toEqual({ workflow_status: "blocked", blocked_from_status: "pending" });
    unblockTask("task", admin, fixture.db);
    expect(taskStatus()).toBe("pending");
    savePage([]);
    blockTask({ taskId: "task", body: "Waiting again." }, admin, fixture.db);
    unblockTask("task", admin, fixture.db);
    expect(taskStatus()).toBe("in_progress");
    expect(events().map((event) => event.event_code)).toEqual(["task.blocked", "task.unblocked", "task.blocked", "task.unblocked"]);
  });

  it("does not expose saved task-page preview metadata to anonymous users", () => {
    savePage([]);

    expect(listAdminPreviewOptions("p1", null, fixture.db)).toEqual([]);
    expect(listAdminPreviewOptions("p1", annotator, fixture.db)).toMatchObject([{ kind: "task_page_state", taskId: "task", taskPageId: "tp1" }]);
    expect(listAdminPreviewOptions("p1", admin, fixture.db)).toHaveLength(1);
  });
});

function savePage(boxes: Parameters<typeof saveTaskPageState>[3]["boxes"]): void {
  const state = retrieveTaskEditorState("task", "tp1", annotator, fixture.db);
  saveTaskPageState("task", "tp1", annotator, { contractVersion: 2, baseStateVersion: state.stateVersion, baseScopeFingerprint: state.scopeFingerprint, boxes, groups: [], relations: [] }, fixture.db);
}

function taskStatus(): string | undefined {
  return fixture.db.query<{ workflow_status: string }, []>("SELECT workflow_status FROM annotation_tasks WHERE id = 'task'").get()?.workflow_status;
}

function events(): Array<{ event_code: string; before_status: string; after_status: string }> {
  return fixture.db.query<{ event_code: string; before_status: string; after_status: string }, []>("SELECT event_code, before_status, after_status FROM task_workflow_events ORDER BY created_at, rowid").all();
}
