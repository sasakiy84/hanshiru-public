import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { retrieveTaskEditorState } from "../src/lib/server/repositories/task-state";
import { POST } from "../src/routes/api/tasks/[taskId]/pages/[taskPageId]/annotations/+server";
import type { AnnotationSaveRequest, CurrentUser } from "../src/lib/types/domain";
import { createMigratedTestDatabase, type MigratedTestDatabase } from "./helpers/test-database";

const annotator: CurrentUser = { id: "ann-user", loginId: "ann", displayName: "Annotator", role: "annotator", locale: "ja" };
let fixture: MigratedTestDatabase;

beforeEach(() => {
  fixture = createMigratedTestDatabase("hanshiru-annotations-api-", 6);
  const now = new Date().toISOString();
  fixture.db.query("INSERT INTO users (id, login_id, display_name, role, locale, password_hash, created_at, updated_at) VALUES (?, ?, ?, 'annotator', 'ja', 'hash', ?, ?)").run(annotator.id, annotator.loginId, annotator.displayName, now, now);
  fixture.db.query("INSERT INTO documents (id, folder_name, title, thumbnail_file_name, page_count) VALUES ('doc-1', 'doc', 'Document', '001.jpg', 1)").run();
  fixture.db.query("INSERT INTO document_pages (id, document_id, file_name, page_order, width, height) VALUES ('page-1', 'doc-1', '001.jpg', 1, 1000, 2000)").run();
  fixture.db.query("INSERT INTO annotation_tasks (id, document_id, assignee_user_id, workflow_status, created_at, updated_at) VALUES ('task-1', 'doc-1', ?, 'pending', ?, ?)").run(annotator.id, now, now);
  fixture.db.query("INSERT INTO annotation_task_pages (id, task_id, document_page_id, task_page_order, created_at) VALUES ('task-page-1', 'task-1', 'page-1', 1, ?)").run(now);
  fixture.db.query("INSERT INTO annotation_categories (id, name, color_main, color_background, color_text, sort_order, created_at, updated_at) VALUES ('cat', 'category', '#000', '#fff', '#000', 1, ?, ?)").run(now, now);
  fixture.db.query("INSERT INTO annotation_group_types (id, name, color_main, sort_order, created_at, updated_at) VALUES ('group-type', 'group', '#000', 1, ?, ?)").run(now, now);
});

afterEach(() => fixture.cleanup());

describe("task page annotation API contract v2", () => {
  it("returns a structured 400 for malformed JSON", async () => {
    const response = await invoke("{", annotator);
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: { code: "malformed_json", reason: messagesByLocale.ja.invalidPayload } });
  });

  it("requires contract version 2 and rejects schema 3 payloads", async () => {
    const response = await invoke(JSON.stringify({ baseRevisionNumber: 0, boxes: [], operations: [] }), annotator);
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "client_upgrade_required" } });
  });

  it.each([
    ["negative version", { baseStateVersion: -1 }],
    ["fractional version", { baseStateVersion: 0.5 }],
    ["malformed fingerprint", { baseScopeFingerprint: "not-a-sha256" }],
    ["unknown field", { operations: [] }],
    ["non-array relations", { relations: {} }]
  ])("rejects %s", async (_label, replacement) => {
    const response = await post({ ...initialRequest(), ...replacement });
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "invalid_annotations" } });
  });

  it("saves current rows and returns state version plus scope fingerprint", async () => {
    const request = initialRequest();
    request.boxes = [{ boxId: "box", xyxyNormalized: [0.1, 0.2, 0.3, 0.4], categoryIds: ["cat"], confidence: 1, text: "title" }];
    const response = await post(request);
    const body = await response.json() as { unchanged: boolean; stateVersion: number; scopeFingerprint: string; savedAt: string };

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ unchanged: false, stateVersion: 1 });
    expect(body.scopeFingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(fixture.db.query<{ count: number }, []>("SELECT COUNT(*) AS count FROM annotation_nodes").get()?.count).toBe(1);
  });

  it("returns 409 without overwriting when the same scope changed", async () => {
    const initial = initialRequest();
    const first = { ...initial, boxes: [{ boxId: "first", xyxyNormalized: [0.1, 0.1, 0.2, 0.2] as [number, number, number, number], categoryIds: [], confidence: 1, text: null }] };
    expect((await post(first)).status).toBe(200);

    const response = await post({ ...initial, boxes: [{ ...first.boxes[0], boxId: "stale" }] });
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "annotation_state_conflict" }, currentStateVersion: 1 });
    expect(fixture.db.query<{ node_id: string }, []>("SELECT node_id FROM annotation_nodes").get()?.node_id).toBe("first");
  });

  it("returns 400 and rolls back duplicate box ids instead of exposing a SQLite error", async () => {
    const request = initialRequest();
    const box = { boxId: "duplicate", xyxyNormalized: [0.1, 0.1, 0.2, 0.2] as [number, number, number, number], categoryIds: [], confidence: 1, text: null };
    request.boxes = [box, { ...box }];

    const response = await post(request);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "invalid_annotations" } });
    expect(fixture.db.query<{ count: number }, []>("SELECT COUNT(*) AS count FROM annotation_nodes").get()?.count).toBe(0);
  });

  it("returns 400 and rolls back group member ids reused across groups", async () => {
    const request = initialRequest();
    request.boxes = [
      { boxId: "one", xyxyNormalized: [0.1, 0.1, 0.2, 0.2], categoryIds: [], confidence: 1, text: null },
      { boxId: "two", xyxyNormalized: [0.3, 0.3, 0.4, 0.4], categoryIds: [], confidence: 1, text: null }
    ];
    request.groups = [
      { groupId: "first", groupTypeIds: ["group-type"], members: [{ memberId: "reused", memberType: "box", memberBoxId: "one", memberOrder: 0 }] },
      { groupId: "second", groupTypeIds: ["group-type"], members: [{ memberId: "reused", memberType: "box", memberBoxId: "two", memberOrder: 0 }] }
    ];

    const response = await post(request);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "invalid_annotations" } });
    expect(fixture.db.query<{ count: number }, []>("SELECT COUNT(*) AS count FROM annotation_nodes").get()?.count).toBe(0);
  });

  it("returns 401 without a user and 404 for a mismatched task page", async () => {
    const unauthenticated = await invoke(JSON.stringify(initialRequest()), null);
    const mismatch = await invoke(JSON.stringify(initialRequest()), annotator, { taskId: "task-1", taskPageId: "other-page" });

    expect(unauthenticated.status).toBe(401);
    expect(mismatch.status).toBe(404);
  });
});

function initialRequest(): AnnotationSaveRequest {
  const state = retrieveTaskEditorState("task-1", "task-page-1", annotator, fixture.db);
  return { contractVersion: 2, baseStateVersion: state.stateVersion, baseScopeFingerprint: state.scopeFingerprint, boxes: [], groups: [], relations: [] };
}

async function post(body: AnnotationSaveRequest | Record<string, unknown>): Promise<Response> {
  return invoke(JSON.stringify(body), annotator);
}

async function invoke(body: string, user: CurrentUser | null, params = { taskId: "task-1", taskPageId: "task-page-1" }): Promise<Response> {
  return await POST({
    request: new Request("http://example.test/api/tasks/task-1/pages/task-page-1/annotations", { method: "POST", headers: { "content-type": "application/json", origin: "http://example.test" }, body }),
    locals: { currentUser: user, locale: "ja", messages: messagesByLocale.ja },
    params
  } as Parameters<typeof POST>[0]) as Response;
}
