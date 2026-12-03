import { writeFileSync } from "node:fs";
import { createCanvas } from "canvas";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { createCategory, retrieveTaskEditorState, saveTaskPageState, upsertSetting } from "../src/lib/server/repositories";
import { getDatabase } from "../src/lib/server/db";
import type { FetchLike } from "../src/lib/server/vlm/graph-type-provider";
import { POST } from "../src/routes/api/tasks/[taskId]/pages/[taskPageId]/vlm/graph-type-candidates/+server";
import { createMigratedTestDatabase, type MigratedTestDatabase } from "./helpers/test-database";
import type { AnnotationBox, AnnotationGraphEdge, AnnotationGraphGroup, CurrentUser, VlmGraphTypeCandidateRequest } from "../src/lib/types/domain";
import { createPrivateDatasetFixture, type PrivateDatasetFixture } from "./helpers/private-dataset";

const admin: CurrentUser = { id: "admin-user", loginId: "admin", displayName: "Admin", role: "admin", locale: "ja" };
const annotator: CurrentUser = { id: "ann-user", loginId: "ann", displayName: "Annotator", role: "annotator", locale: "ja" };
const boxes: AnnotationBox[] = [
  { boxId: "source-box", xyxyNormalized: [0.1, 0.1, 0.3, 0.3], categoryIds: [], confidence: 1, text: "source" },
  { boxId: "target-box", xyxyNormalized: [0.55, 0.55, 0.75, 0.75], categoryIds: [], confidence: 1, text: "target" },
];
const groups: AnnotationGraphGroup[] = [
  { groupId: "group-1", groupTypeIds: [], members: [{ memberId: "member-1", memberType: "box", memberBoxId: "source-box", memberOrder: 0 }] },
];
const edges: AnnotationGraphEdge[] = [
  { edgeId: "edge-1", relationTypeIds: [], source: { nodeType: "box", boxId: "source-box" }, target: { nodeType: "box", boxId: "target-box" } },
];

let database: MigratedTestDatabase;
let dataset: PrivateDatasetFixture;
let previousApiKey: string | undefined;

beforeEach(() => {
  previousApiKey = process.env.VLM_RELATION_API_KEY;
  process.env.VLM_RELATION_API_KEY = "test-secret-key";
  database = createMigratedTestDatabase("hanshiru-vlm-graph-api-");
  dataset = createPrivateDatasetFixture("hanshiru-vlm-graph-api-images-");
  seedTask();
  writeTestPng(dataset.imagePath("doc", "001.png"));
  writeTestPng(dataset.imagePath("doc", "002.png"));
  upsertSetting("vlm_relation_base_url", "http://vlm.test/v1", admin);
  upsertSetting("vlm_relation_model", "google/gemma-4-12B-it", admin);
  upsertSetting("vlm_relation_timeout_ms", "30000", admin);
  upsertSetting("vlm_relation_image_fetch_timeout_ms", "10000", admin);
  upsertSetting("vlm_relation_image_max_bytes", "10485760", admin);
});

afterEach(() => {
  dataset.cleanup();
  database.cleanup();
  if (previousApiKey === undefined) {
    delete process.env.VLM_RELATION_API_KEY;
  } else {
    process.env.VLM_RELATION_API_KEY = previousApiKey;
  }
});

describe("VLM graph type candidate API", () => {
  it("returns relation type candidates for an existing edge from current client graph", async () => {
    const response = await postCandidate(buildRequestBody({ kind: "edge", edgeId: "edge-1" }), async () =>
      Response.json({
        choices: [{ message: { content: '{"typeIds":["rel-caption"],"confidence":0.71,"reason":"caption"}' } }],
      }),
    );
    const text = await response.text();
    const body = JSON.parse(text) as { candidate: { typeIds: string[] }; promptPreview: { target: { kind: string }; typeOptions: Array<{ id: string }> } };

    expect(response.status).toBe(200);
    expect(body.candidate.typeIds).toEqual(["rel-caption"]);
    expect(body.promptPreview.target.kind).toBe("edge");
    expect(body.promptPreview.typeOptions).toEqual([{ id: "rel-caption", name: "caption_of", descriptionMarkdown: "caption" }]);
    expect(text).not.toContain("test-secret-key");
    expect(text).not.toContain("http://vlm.test");
  });

  it("returns group type candidates for an existing group", async () => {
    const response = await postCandidate(buildRequestBody({ kind: "group", groupId: "group-1" }), async () =>
      Response.json({
        choices: [{ message: { content: '{"typeIds":["grp-related"],"confidence":0.64,"reason":"same region"}' } }],
      }),
    );
    const body = await response.json() as { candidate: { typeIds: string[] }; promptPreview: { target: { kind: string }; typeOptions: Array<{ id: string }> } };

    expect(response.status).toBe(200);
    expect(body.candidate.typeIds).toEqual(["grp-related"]);
    expect(body.promptPreview.target.kind).toBe("group");
    expect(body.promptPreview.typeOptions).toEqual([{ id: "grp-related", name: "related boxes", descriptionMarkdown: "related" }]);
  });

  it("uses the current unsaved client graph", async () => {
    const response = await postCandidate({ ...buildRequestBody({ kind: "edge", edgeId: "edge-1" }), boxes: [{ ...boxes[0], text: "changed on client" }, boxes[1]] }, async () =>
      Response.json({
        choices: [{ message: { content: '{"typeIds":[],"confidence":0.4,"reason":"none"}' } }],
      }),
    );
    const body = await response.json() as { candidate: { typeIds: string[] }; promptPreview: { target: { sourceNode?: { text: string | null } } } };

    expect(response.status).toBe(200);
    expect(body.candidate.typeIds).toEqual([]);
    expect(body.promptPreview.target.sourceNode?.text).toBe("changed on client");
  });

  it("returns 400 when the selected target is missing from the current graph", async () => {
    const response = await postCandidate(buildRequestBody({ kind: "edge", edgeId: "missing-edge" }), async () => Response.json({}));
    const body = await response.json() as { error: { code: string; reason: string } };

    expect(response.status).toBe(400);
    expect(body.error).toEqual({ code: "invalid_annotations", reason: messagesByLocale.ja.invalidAnnotations });
  });

  it("returns relation type candidates with an in-memory cross-page composite image", async () => {
    const stateVersion = seedSavedCrossPageRelation();
    let providerRequestBody: unknown = null;
    const response = await postCandidate(
      {
        target: {
          kind: "crossPageRelation",
          relationId: "cross-relation",
        },
        stateVersion,
      },
      async (_input, init) => {
        providerRequestBody = JSON.parse(String(init?.body)) as unknown;
        return Response.json({
          choices: [{ message: { content: '{"typeIds":["rel-caption"],"confidence":0.76,"reason":"across pages"}' } }],
        });
      },
    );
    const body = await response.json() as {
      candidate: { typeIds: string[] };
      promptPreview: {
        imageDataUrl: string;
        target: {
          kind: string;
          relationId: string;
          sourceNode: { taskPageId: string };
          targetNode: { taskPageId: string };
        };
      };
    };

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body.candidate.typeIds).toEqual(["rel-caption"]);
    expect(body.promptPreview.imageDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(body.promptPreview.target).toMatchObject({
      kind: "crossPageRelation",
      relationId: "cross-relation",
      sourceNode: { taskPageId: "task-page-1" },
      targetNode: { taskPageId: "task-page-2" },
    });
    const serializedProviderRequest = JSON.stringify(providerRequestBody);
    expect(serializedProviderRequest).toContain(body.promptPreview.imageDataUrl);
    expect(serializedProviderRequest).not.toContain("test-secret-key");
    expect(JSON.stringify(body)).not.toContain("http://vlm.test");
  });

  it("returns 409 before reading images when a cross-page request has a stale state version", async () => {
    const stateVersion = seedSavedCrossPageRelation();
    let providerCalled = false;
    const response = await postCandidate(
      {
        target: {
          kind: "crossPageRelation",
          relationId: "cross-relation",
        },
        stateVersion: stateVersion - 1,
      },
      async () => {
        providerCalled = true;
        return Response.json({});
      },
    );
    const body = await response.json() as { error: { code: string; reason: string } };

    expect(response.status).toBe(409);
    expect(body.error).toEqual({
      code: "state_version_conflict",
      reason: messagesByLocale.ja.taskStateChanged,
    });
    expect(providerCalled).toBe(false);
  });

  it("rejects cross-page candidates when the task is no longer editable", async () => {
    const stateVersion = seedSavedCrossPageRelation();
    getDatabase().query("UPDATE annotation_tasks SET workflow_status = 'submitted' WHERE id = 'task-1'").run();
    let providerCalled = false;
    const response = await postCandidate(
      {
        target: {
          kind: "crossPageRelation",
          relationId: "cross-relation",
        },
        stateVersion,
      },
      async () => {
        providerCalled = true;
        return Response.json({});
      },
    );
    const body = await response.json() as { error: { code: string; reason: string } };

    expect(response.status).toBe(403);
    expect(body.error).toEqual({ code: "forbidden", reason: messagesByLocale.ja.forbidden });
    expect(providerCalled).toBe(false);
  });
});

function seedSavedCrossPageRelation(): number {
  const db = getDatabase();
  const now = new Date().toISOString();
  db.query("INSERT INTO document_pages (id, document_id, file_name, page_order, width, height) VALUES ('page-2', 'doc-1', '002.png', 2, 100, 100)").run();
  db.query("INSERT INTO annotation_task_pages (id, task_id, document_page_id, task_page_order, created_at) VALUES ('task-page-2', 'task-1', 'page-2', 2, ?)").run(now);

  const remote = retrieveTaskEditorState("task-1", "task-page-2", annotator);
  const savedRemote = saveTaskPageState("task-1", "task-page-2", annotator, {
    contractVersion: 2,
    baseStateVersion: remote.stateVersion,
    baseScopeFingerprint: remote.scopeFingerprint,
    boxes: [{ ...boxes[1], boxId: "remote-box", text: "remote target" }],
    groups: [],
    relations: [],
  });
  const local = retrieveTaskEditorState("task-1", "task-page-1", annotator);
  const savedLocal = saveTaskPageState("task-1", "task-page-1", annotator, {
    contractVersion: 2,
    baseStateVersion: savedRemote.stateVersion,
    baseScopeFingerprint: local.scopeFingerprint,
    boxes,
    groups,
    relations: [{
      relationId: "cross-relation",
      relationTypeIds: [],
      source: { taskPageId: "task-page-1", nodeType: "box", nodeId: "source-box" },
      target: { taskPageId: "task-page-2", nodeType: "box", nodeId: "remote-box" },
    }],
  });
  return savedLocal.stateVersion;
}

function seedTask(): void {
  const db = getDatabase();
  const now = new Date().toISOString();
  db.query(`INSERT INTO users (id, login_id, display_name, role, locale, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, 'ja', 'hash', ?, ?), (?, ?, ?, ?, 'ja', 'hash', ?, ?)`).run(admin.id, admin.loginId, admin.displayName, admin.role, now, now, annotator.id, annotator.loginId, annotator.displayName, annotator.role, now, now);
  db.query("INSERT INTO documents (id, folder_name, title, thumbnail_file_name, page_count) VALUES ('doc-1', 'doc', 'Document', '001.png', 1)").run();
  db.query("INSERT INTO document_pages (id, document_id, file_name, page_order, width, height) VALUES ('page-1', 'doc-1', '001.png', 1, 100, 100)").run();
  db.query("INSERT INTO annotation_tasks (id, document_id, assignee_user_id, workflow_status, created_at, updated_at) VALUES ('task-1', 'doc-1', ?, 'pending', ?, ?)").run(annotator.id, now, now);
  db.query("INSERT INTO annotation_task_pages (id, task_id, document_page_id, task_page_order, created_at) VALUES ('task-page-1', 'task-1', 'page-1', 1, ?)").run(now);
  createCategory({ name: "figure", colorMain: "#dc2626", descriptionMarkdown: "" }, admin);
  db.query("INSERT INTO annotation_relation_types (id, name, description_markdown, color_main, sort_order, is_selectable, created_at, updated_at) VALUES ('rel-caption', 'caption_of', 'caption', '#0f766e', 1, 1, ?, ?)").run(now, now);
  db.query("INSERT INTO annotation_group_types (id, name, description_markdown, color_main, sort_order, is_selectable, created_at, updated_at) VALUES ('grp-related', 'related boxes', 'related', '#7c3aed', 1, 1, ?, ?)").run(now, now);
}

function writeTestPng(path: string): void {
  const canvas = createCanvas(100, 100);
  const context = canvas.getContext("2d");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, 100, 100);
  context.fillStyle = "#222222";
  context.fillRect(10, 10, 20, 20);
  context.fillRect(55, 55, 20, 20);
  writeFileSync(path, canvas.toBuffer("image/png"));
}

function buildRequestBody(
  target: Extract<VlmGraphTypeCandidateRequest, { target: { kind: "edge" | "group" } }>["target"],
): Extract<VlmGraphTypeCandidateRequest, { target: { kind: "edge" | "group" } }> {
  return {
    target,
    imageWidth: 100,
    imageHeight: 100,
    boxes,
    groups,
    edges,
  };
}

async function postCandidate(body: unknown, fetchMock: FetchLike): Promise<Response> {
  return await POST({
    request: new Request("http://example.test/api/tasks/task-1/pages/task-page-1/vlm/graph-type-candidates", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    fetch: fetchMock,
    locals: { currentUser: annotator, locale: "ja", messages: messagesByLocale.ja },
    params: { taskId: "task-1", taskPageId: "task-page-1" },
  } as Parameters<typeof POST>[0]) as Response;
}

it.each([
  { groups: [null] }, { edges: [null] }, { groups: [{ ...groups[0], members: [null] }] },
  { groups: [{ ...groups[0], groupTypeIds: null }] }, { edges: [{ ...edges[0], source: null }] },
  { edges: [{ ...edges[0], relationTypeIds: 7 }] }, { boxes: [{ ...boxes[0], confidence: null }] },
  { boxes: [{ ...boxes[0], xyxyNormalized: [0, 0, 2, 1] }] },
])("rejects malformed graph fields before contacting the provider: %j", async (invalid) => {
  let calls = 0;
  const response = await postCandidate({ ...buildRequestBody({ kind: "edge", edgeId: "edge-1" }), ...invalid }, async () => { calls += 1; return Response.json({}); });
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: { code: "invalid_annotations", reason: messagesByLocale.ja.invalidAnnotations } });
  expect(calls).toBe(0);
});

it.each([0, -1, 1.5])("rejects invalid image dimensions: %s", async (size) => {
  const response = await postCandidate({ ...buildRequestBody({ kind: "edge", edgeId: "edge-1" }), imageWidth: size }, async () => { throw new Error("Provider must not be called"); });
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: { code: "invalid_image_size" } });
});

it("rejects a negative cross-page state version", async () => {
  const response = await postCandidate({ target: { kind: "crossPageRelation", relationId: "relation" }, stateVersion: -1 }, async () => { throw new Error("Provider must not be called"); });
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: { code: "invalid_annotations" } });
});
