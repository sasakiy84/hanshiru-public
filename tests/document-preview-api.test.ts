import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { retrieveTaskEditorState, saveTaskPageState } from "../src/lib/server/repositories/task-state";
import { POST } from "../src/routes/documents/[documentFolder]/[pageFileName]/preview/+server";
import type { CurrentUser } from "../src/lib/types/domain";
import { createMigratedTestDatabase, type MigratedTestDatabase } from "./helpers/test-database";

const user: CurrentUser = { id: "user", loginId: "user", displayName: "User", role: "annotator", locale: "ja" };
let fixture: MigratedTestDatabase;

beforeEach(() => {
  fixture = createMigratedTestDatabase("hanshiru-document-preview-api-");
  const now = new Date().toISOString();
  fixture.db.query("INSERT INTO users (id, login_id, display_name, role, password_hash, created_at, updated_at) VALUES ('user', 'user', 'User', 'annotator', 'hash', ?, ?)").run(now, now);
  fixture.db.query("INSERT INTO documents (id, folder_name, title, thumbnail_file_name, page_count) VALUES ('doc', 'doc', 'Document', '1.jpg', 2)").run();
  fixture.db.query("INSERT INTO document_pages (id, document_id, file_name, page_order, width, height) VALUES ('p1', 'doc', '1.jpg', 1, 100, 200), ('p2', 'doc', '2.jpg', 2, 100, 200)").run();
  fixture.db.query("INSERT INTO annotation_tasks (id, document_id, assignee_user_id, workflow_status, created_at, updated_at) VALUES ('task', 'doc', 'user', 'pending', ?, ?)").run(now, now);
  fixture.db.query("INSERT INTO annotation_task_pages (id, task_id, document_page_id, task_page_order, created_at) VALUES ('tp1', 'task', 'p1', 1, ?), ('tp2', 'task', 'p2', 2, ?)").run(now, now);
});

afterEach(() => fixture.cleanup());

describe("document preview API", () => {
  it("returns 401 before parsing an anonymous preview payload", async () => {
    const response = await POST({
      request: new Request("http://example.test/documents/doc/1.jpg/preview", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{",
      }),
      locals: { currentUser: null, messages: messagesByLocale.en },
      params: { documentFolder: "doc", pageFileName: "1.jpg" },
    } as Parameters<typeof POST>[0]) as Response;

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({
      error: {
        code: "unauthenticated",
        reason: messagesByLocale.en.signInRequired,
      },
    });
  });

  it("returns same-page relations without exposing cross-page relation data", async () => {
    const remote = retrieveTaskEditorState("task", "tp2", user, fixture.db);
    const remoteSaved = saveTaskPageState("task", "tp2", user, {
      contractVersion: 2,
      baseStateVersion: remote.stateVersion,
      baseScopeFingerprint: remote.scopeFingerprint,
      boxes: [{ boxId: "remote", xyxyNormalized: [0.1, 0.1, 0.2, 0.2], categoryIds: [], confidence: 1, text: null }],
      groups: [],
      relations: [],
    }, fixture.db);
    const local = retrieveTaskEditorState("task", "tp1", user, fixture.db);
    saveTaskPageState("task", "tp1", user, {
      contractVersion: 2,
      baseStateVersion: remoteSaved.stateVersion,
      baseScopeFingerprint: local.scopeFingerprint,
      boxes: [
        { boxId: "first", xyxyNormalized: [0.2, 0.2, 0.3, 0.3], categoryIds: [], confidence: 1, text: null },
        { boxId: "second", xyxyNormalized: [0.4, 0.4, 0.5, 0.5], categoryIds: [], confidence: 1, text: null },
      ],
      groups: [],
      relations: [
        { relationId: "same", relationTypeIds: [], source: { taskPageId: "tp1", nodeType: "box", nodeId: "first" }, target: { taskPageId: "tp1", nodeType: "box", nodeId: "second" } },
        { relationId: "cross", relationTypeIds: [], source: { taskPageId: "tp1", nodeType: "box", nodeId: "first" }, target: { taskPageId: "tp2", nodeType: "box", nodeId: "remote" } },
      ],
    }, fixture.db);

    const response = await POST({
      request: new Request("http://example.test/documents/doc/1.jpg/preview", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ target: "task-page:tp1" }),
      }),
      locals: { currentUser: user, messages: messagesByLocale.ja },
      params: { documentFolder: "doc", pageFileName: "1.jpg" },
    } as Parameters<typeof POST>[0]) as Response;
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.relations.map((relation: { relationId: string }) => relation.relationId)).toEqual(["same"]);
    expect(body.documentState.edges.map((edge: { edgeId: string }) => edge.edgeId)).toEqual(["same"]);
    expect(body).not.toHaveProperty("remoteNodeSummaries");
    expect(body).not.toHaveProperty("taskPages");
  });
});

describe("file-backed document candidates", () => {
  it("returns file updates, then a controlled error for invalid or deleted candidates", async () => {
    const { writeCandidateFixture } = await import("./helpers/candidate-files");
    const { writeFileSync, unlinkSync } = await import("node:fs");
    const { parseAnnotationPreviewResponse } = await import("../src/lib/annotation/save-response");
    const now = new Date().toISOString();
    const path = writeCandidateFixture({ importSourceId: "source", documentPageId: "p1", rawPayload: { boxes: [{ xyxyNormalized: [0.1, 0.1, 0.8, 0.8], categoryIds: ["unknown"] }] } }, fixture.db);
    const preview = async (): Promise<Response> => await POST({ request: new Request("http://example.test/documents/doc/1.jpg/preview", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ target: "import-source:source" }) }), locals: { currentUser: user, messages: messagesByLocale.en }, params: { documentFolder: "doc", pageFileName: "1.jpg" } } as Parameters<typeof POST>[0]);
    const response = await preview();
    const body: unknown = await response.json();
    expect(response.status).toBe(200);
    const parsed = parseAnnotationPreviewResponse(body);
    expect(parsed?.documentState.boxes[0].categoryIds).toEqual(["unknown"]);
    expect(parseAnnotationPreviewResponse({ ...parsed, relations: [{ source: "invalid" }] })).toBeNull();
    writeFileSync(path, "{}");
    const invalid = await preview();
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toEqual({ error: { code: "invalid_candidate", reason: messagesByLocale.en.invalidImportPayload } });
    unlinkSync(path);
    const missing = await preview();
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: { code: "candidate_missing", reason: messagesByLocale.en.importSnapshotMissing } });
  });
});

describe("canonical preview target validation", () => {
  it.each([{ target: "import:source" }, { target: "unknown" }, { target: 3 }, { mode: "import", id: "source" }])("rejects an unsupported target %#", async (payload) => {
    const response = await POST({ request: new Request("http://example.test/documents/doc/1.jpg/preview", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) }), locals: { currentUser: user, messages: messagesByLocale.en }, params: { documentFolder: "doc", pageFileName: "1.jpg" } } as Parameters<typeof POST>[0]);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: { code: "invalid_preview_target", reason: messagesByLocale.en.invalidPayload } });
  });
});
