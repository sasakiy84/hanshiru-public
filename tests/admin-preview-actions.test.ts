import { isRedirect, type ActionFailure } from "@sveltejs/kit";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { reviewTask, submitTask } from "../src/lib/server/repositories";
import { retrieveTaskEditorState, saveTaskPageState } from "../src/lib/server/repositories/task-state";
import { actions, load } from "../src/routes/admin/preview/[documentFolder]/[pageFileName]/+page.server";
import type { CurrentUser } from "../src/lib/types/domain";
import { createMigratedTestDatabase, type MigratedTestDatabase } from "./helpers/test-database";

const admin: CurrentUser = { id: "admin", loginId: "admin", displayName: "Admin", role: "admin", locale: "ja" };
const annotator: CurrentUser = { id: "annotator", loginId: "annotator", displayName: "Annotator", role: "annotator", locale: "ja" };
let fixture: MigratedTestDatabase;

beforeEach(() => {
  fixture = createMigratedTestDatabase("hanshiru-admin-preview-actions-");
  const now = new Date().toISOString();
  fixture.db.query("INSERT INTO users (id, login_id, display_name, role, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, 'hash', ?, ?), (?, ?, ?, ?, 'hash', ?, ?)").run(admin.id, admin.loginId, admin.displayName, admin.role, now, now, annotator.id, annotator.loginId, annotator.displayName, annotator.role, now, now);
  fixture.db.query("INSERT INTO documents (id, folder_name, title, thumbnail_file_name, page_count) VALUES ('doc', 'doc', 'Document', '001.jpg', 1)").run();
  fixture.db.query("INSERT INTO document_pages (id, document_id, file_name, page_order, width, height) VALUES ('page', 'doc', '001.jpg', 1, 1000, 2000)").run();
  fixture.db.query("INSERT INTO annotation_tasks (id, document_id, assignee_user_id, workflow_status, created_at, updated_at) VALUES ('task', 'doc', ?, 'pending', ?, ?)").run(annotator.id, now, now);
  fixture.db.query("INSERT INTO annotation_task_pages (id, task_id, document_page_id, task_page_order, created_at) VALUES ('task-page', 'task', 'page', 1, ?)").run(now);
  const state = retrieveTaskEditorState("task", "task-page", annotator, fixture.db);
  saveTaskPageState("task", "task-page", annotator, { contractVersion: 2, baseStateVersion: 0, baseScopeFingerprint: state.scopeFingerprint, boxes: [{ boxId: "box", xyxyNormalized: [0.1, 0.1, 0.2, 0.2], categoryIds: [], confidence: 1, text: null }], groups: [], relations: [] }, fixture.db);
  submitTask("task", annotator, fixture.db);
});

afterEach(() => fixture.cleanup());

describe("admin preview current-state actions", () => {
  it("stores a page-scoped comment without a revision pointer", async () => {
    await expectRedirect(runAction("comment", { taskId: "task", taskPageId: "task-page", body: "Check the title." }), "?target=task-page%3Atask-page");
    expect(fixture.db.query<{ annotation_task_page_id: string; body: string }, []>("SELECT annotation_task_page_id, body FROM task_comments WHERE task_id = 'task'").get()).toEqual({ annotation_task_page_id: "task-page", body: "Check the title." });
  });

  it("returns a reviewed task and records a server-generated workflow event", async () => {
    reviewTask("task", admin, fixture.db);
    await expectRedirect(runAction("returnToEdit", { taskId: "task", taskPageId: "task-page", body: "Revise it." }), "/annotate/task/task-page");
    expect(fixture.db.query<{ workflow_status: string }, []>("SELECT workflow_status FROM annotation_tasks WHERE id = 'task'").get()?.workflow_status).toBe("in_progress");
    expect(fixture.db.query<{ event_code: string; before_status: string; after_status: string }, []>("SELECT event_code, before_status, after_status FROM task_workflow_events ORDER BY created_at DESC, rowid DESC LIMIT 1").get()).toEqual({ event_code: "task.returned", before_status: "reviewed", after_status: "in_progress" });
    expect(fixture.db.query<{ annotation_task_page_id: string; comment_type: string }, []>("SELECT annotation_task_page_id, comment_type FROM task_comments WHERE body = 'Revise it.'").get()).toEqual({ annotation_task_page_id: "task-page", comment_type: "return" });
  });
});

type ActionName = "comment" | "returnToEdit";

async function runAction(name: ActionName, form: Record<string, string>): Promise<unknown | ActionFailure> {
  const action = actions[name];
  if (action === undefined) throw new Error(`${name} action is missing`);
  return await action({ request: new Request("http://example.test/admin/preview/doc/001.jpg", { method: "POST", body: new URLSearchParams(form) }), locals: { currentUser: admin, messages: messagesByLocale.ja }, params: { documentFolder: "doc", pageFileName: "001.jpg" } } as Parameters<typeof action>[0]);
}

async function expectRedirect(promise: Promise<unknown>, location: string): Promise<void> {
  try {
    await promise;
    throw new Error("action did not redirect");
  } catch (caught) {
    if (!isRedirect(caught)) throw caught;
    expect(caught.status).toBe(303);
    expect(caught.location).toBe(location);
  }
}


describe("canonical admin preview targets", () => {
  it("loads a current task page with the target parameter", async () => {
    const result = await load({ locals: { currentUser: admin, messages: messagesByLocale.ja }, params: { documentFolder: "doc", pageFileName: "001.jpg" }, url: new URL("http://example.test/admin/preview/doc/001.jpg?target=task-page:task-page") } as Parameters<typeof load>[0]);
    expect(result).toMatchObject({ selectedTarget: "task-page:task-page", selectedTaskPage: { taskId: "task", taskPageId: "task-page" } });
  });
  it("rejects the old mode and id parameters", async () => {
    await expect(load({ locals: { currentUser: admin, messages: messagesByLocale.ja }, params: { documentFolder: "doc", pageFileName: "001.jpg" }, url: new URL("http://example.test/admin/preview/doc/001.jpg?mode=task-page&id=task-page") } as Parameters<typeof load>[0])).rejects.toMatchObject({ status: 400 });
  });
});
