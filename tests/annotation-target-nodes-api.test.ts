import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { retrieveTaskEditorState, saveTaskPageState } from "../src/lib/server/repositories/task-state";
import { GET } from "../src/routes/api/tasks/[taskId]/pages/[targetTaskPageId]/annotation-nodes/+server";
import type { CurrentUser } from "../src/lib/types/domain";
import { createMigratedTestDatabase, type MigratedTestDatabase } from "./helpers/test-database";

const user: CurrentUser = { id: "user", loginId: "user", displayName: "User", role: "annotator", locale: "ja" };
let fixture: MigratedTestDatabase;

beforeEach(() => {
  fixture = createMigratedTestDatabase("hanshiru-target-api-", 6);
  const now = new Date().toISOString();
  fixture.db.query("INSERT INTO users (id, login_id, display_name, role, password_hash, created_at, updated_at) VALUES ('user', 'user', 'User', 'annotator', 'hash', ?, ?)").run(now, now);
  fixture.db.query("INSERT INTO documents (id, folder_name, title, thumbnail_file_name, page_count) VALUES ('doc', 'doc', 'Document', '1.jpg', 2)").run();
  fixture.db.query("INSERT INTO document_pages (id, document_id, file_name, page_order, width, height) VALUES ('p1', 'doc', '1.jpg', 1, 100, 200), ('p2', 'doc', '2.jpg', 2, 100, 200)").run();
  fixture.db.query("INSERT INTO annotation_tasks (id, document_id, assignee_user_id, workflow_status, created_at, updated_at) VALUES ('task', 'doc', 'user', 'pending', ?, ?)").run(now, now);
  fixture.db.query("INSERT INTO annotation_task_pages (id, task_id, document_page_id, task_page_order, created_at) VALUES ('tp1', 'task', 'p1', 1, ?), ('tp2', 'task', 'p2', 2, ?)").run(now, now);
  const state = retrieveTaskEditorState("task", "tp2", user, fixture.db);
  saveTaskPageState("task", "tp2", user, { contractVersion: 2, baseStateVersion: 0, baseScopeFingerprint: state.scopeFingerprint, boxes: [{ boxId: "target", xyxyNormalized: [0.1, 0.1, 0.2, 0.2], categoryIds: [], confidence: 1, text: "Target" }], groups: [], relations: [] }, fixture.db);
});

afterEach(() => fixture.cleanup());

describe("annotation target nodes API", () => {
  it("returns saved nodes and the task-wide state version", async () => {
    const response = await invoke("task", "tp2", user);
    const body = await response.json() as { stateVersion: number; taskPage: { id: string }; document: { boxes: Array<{ boxId: string }> } };
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ stateVersion: 1, taskPage: { id: "tp2" } });
    expect(body.document.boxes.map((box) => box.boxId)).toEqual(["target"]);
  });

  it("rejects a page from another task and unauthenticated access", async () => {
    const mismatch = await invoke("other-task", "tp2", user);
    const unauthenticated = await invoke("task", "tp2", null);
    expect(mismatch.status).toBe(404);
    expect(unauthenticated.status).toBe(401);
  });
});

async function invoke(taskId: string, taskPageId: string, currentUser: CurrentUser | null): Promise<Response> {
  return await GET({
    locals: { currentUser, locale: "ja", messages: messagesByLocale.ja },
    params: { taskId, targetTaskPageId: taskPageId }
  } as Parameters<typeof GET>[0]) as Response;
}
