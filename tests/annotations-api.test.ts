import { mkdirSync, writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { createCanvas } from "canvas";
import { createPrivateDatasetFixture, type PrivateDatasetFixture } from "./helpers/private-dataset";
import { importMetadataDocuments } from "../src/lib/server/repositories/documents";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { retrieveTaskEditorState } from "../src/lib/server/repositories/task-state";
import { POST } from "../src/routes/api/tasks/[taskId]/pages/[taskPageId]/annotations/+server";
import type { AnnotationSaveRequest, CurrentUser } from "../src/lib/types/domain";
import { createMigratedTestDatabase, type MigratedTestDatabase } from "./helpers/test-database";

const annotator: CurrentUser = { id: "ann-user", loginId: "ann", displayName: "Annotator", role: "annotator", locale: "ja" };
let fixture: MigratedTestDatabase;
let dataset: PrivateDatasetFixture;

beforeEach(() => {
  fixture = createMigratedTestDatabase("hanshiru-annotations-api-");
  dataset = createPrivateDatasetFixture("hanshiru-save-images-");
  writeFileSync(dataset.imagePath("doc", "001.jpg"), createCanvas(320, 240).toBuffer("image/jpeg"));
  const now = new Date().toISOString();
  fixture.db.query("INSERT INTO users (id, login_id, display_name, role, locale, password_hash, created_at, updated_at) VALUES (?, ?, ?, 'annotator', 'ja', 'hash', ?, ?)").run(annotator.id, annotator.loginId, annotator.displayName, now, now);
  fixture.db.query("INSERT INTO documents (id, folder_name, title, thumbnail_file_name, page_count) VALUES ('doc-1', 'doc', 'Document', '001.jpg', 1)").run();
  fixture.db.query("INSERT INTO document_pages (id, document_id, file_name, page_order, width, height) VALUES ('page-1', 'doc-1', '001.jpg', 1, 1000, 2000)").run();
  fixture.db.query("INSERT INTO annotation_tasks (id, document_id, assignee_user_id, workflow_status, created_at, updated_at) VALUES ('task-1', 'doc-1', ?, 'pending', ?, ?)").run(annotator.id, now, now);
  fixture.db.query("INSERT INTO annotation_task_pages (id, task_id, document_page_id, task_page_order, created_at) VALUES ('task-page-1', 'task-1', 'page-1', 1, ?)").run(now);
  fixture.db.query("INSERT INTO annotation_categories (id, name, color_main, color_background, color_text, sort_order, created_at, updated_at) VALUES ('cat', 'category', '#000', '#fff', '#000', 1, ?, ?)").run(now, now);
  fixture.db.query("INSERT INTO annotation_group_types (id, name, color_main, sort_order, created_at, updated_at) VALUES ('group-type', 'group', '#000', 1, ?, ?)").run(now, now);
});

afterEach(() => { dataset.cleanup(); fixture.cleanup(); });

describe("task page annotation API contract v2", () => {
  it.each(["submitted", "reviewed", "blocked"] as const)("rejects saves while %s without changing the current state", async (status) => {
    const request = initialRequest();
    fixture.db.query("UPDATE annotation_tasks SET workflow_status = ?, blocked_from_status = ?").run(status, status === "blocked" ? "in_progress" : null);

    const response = await post(request);

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "forbidden" } });
    expect(fixture.db.query("SELECT annotation_state_version, last_saved_at FROM annotation_tasks").get()).toEqual({ annotation_state_version: 0, last_saved_at: null });
    expect(fixture.db.query("SELECT COUNT(*) AS count FROM annotation_nodes").get()).toEqual({ count: 0 });
  });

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
    params,
    fetch: globalThis.fetch
  } as Parameters<typeof POST>[0]) as Response;
}


it("records actual image dimensions on save and keeps them across metadata imports", async () => {
  expect((await post(initialRequest())).status).toBe(200);
  expect(fixture.db.query("SELECT width,height FROM document_pages").get()).toEqual({ width: 320, height: 240 });
  const admin: CurrentUser = { ...annotator, role: "admin" };
  importMetadataDocuments([{ folderName: "doc", title: "Document", creator: "", repository: "", collectionName: "", documentType: "", thumbnailFileName: "001.jpg", pages: [{ fileName: "001.jpg", pageOrder: 1, width: 999, height: 888 }] }], admin, fixture.db);
  expect(fixture.db.query("SELECT width,height FROM document_pages").get()).toEqual({ width: 320, height: 240 });
  importMetadataDocuments([{ folderName: "doc", title: "Document", creator: "", repository: "", collectionName: "", documentType: "", thumbnailFileName: "001.jpg", pages: [{ fileName: "001.jpg", pageOrder: 1, width: null, height: null }] }], admin, fixture.db);
  expect(fixture.db.query("SELECT width,height FROM document_pages").get()).toEqual({ width: 320, height: 240 });
});

it("measures the image from the configured direct root on save", async () => {
  const imageRoot = join(fixture.directory, "direct-root");
  mkdirSync(join(imageRoot, "doc"), { recursive: true });
  writeFileSync(join(imageRoot, "doc", "001.jpg"), createCanvas(640, 480).toBuffer("image/jpeg"));
  fixture.db.query("INSERT INTO app_settings (key,value,updated_by_user_id,updated_at) VALUES ('image_root_directory',?,'ann-user',CURRENT_TIMESTAMP)").run(imageRoot);
  expect((await post(initialRequest())).status).toBe(200);
  expect(fixture.db.query("SELECT width,height FROM document_pages").get()).toEqual({ width: 640, height: 480 });
});

it("refreshes actual dimensions even when the annotations are unchanged", async () => {
  expect((await post(initialRequest())).status).toBe(200);
  writeFileSync(dataset.imagePath("doc", "001.jpg"), createCanvas(640, 480).toBuffer("image/jpeg"));
  const response = await post(initialRequest());
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ unchanged: true, stateVersion: 1 });
  expect(fixture.db.query("SELECT width,height FROM document_pages").get()).toEqual({ width: 640, height: 480 });
});

it("keeps annotations and dimensions untouched when the source image cannot be read", async () => {
  unlinkSync(dataset.imagePath("doc", "001.jpg"));
  const response = await post(initialRequest());
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: { code: "image_unavailable" } });
  expect(fixture.db.query("SELECT last_saved_at FROM annotation_task_pages").get()).toEqual({ last_saved_at: null });
  expect(fixture.db.query("SELECT width,height FROM document_pages").get()).toEqual({ width: 1000, height: 2000 });
});
