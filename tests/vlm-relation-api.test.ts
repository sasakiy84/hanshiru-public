import { writeFileSync } from "node:fs";
import { createCanvas } from "canvas";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { createCategory, upsertSetting } from "../src/lib/server/repositories";
import { getDatabase } from "../src/lib/server/db";
import type { FetchLike } from "../src/lib/server/vlm/relation-provider";
import { POST } from "../src/routes/api/tasks/[taskId]/pages/[taskPageId]/vlm/relation-candidates/+server";
import { createMigratedTestDatabase, type MigratedTestDatabase } from "./helpers/test-database";
import type { AnnotationBox, CurrentUser, VlmRelationCandidateRequest } from "../src/lib/types/domain";
import { createPrivateDatasetFixture, type PrivateDatasetFixture } from "./helpers/private-dataset";

const admin: CurrentUser = { id: "admin-user", loginId: "admin", displayName: "Admin", role: "admin", locale: "ja" };
const annotator: CurrentUser = { id: "ann-user", loginId: "ann", displayName: "Annotator", role: "annotator", locale: "ja" };
const boxes: AnnotationBox[] = [
  { boxId: "source-box", xyxyNormalized: [0.1, 0.1, 0.3, 0.3], categoryIds: [], confidence: 1, text: "source" },
  { boxId: "target-box", xyxyNormalized: [0.55, 0.55, 0.75, 0.75], categoryIds: [], confidence: 1, text: "target" },
];

let database: MigratedTestDatabase;
let dataset: PrivateDatasetFixture;
let previousApiKey: string | undefined;

beforeEach(() => {
  previousApiKey = process.env.VLM_RELATION_API_KEY;
  process.env.VLM_RELATION_API_KEY = "test-secret-key";
  database = createMigratedTestDatabase("hanshiru-vlm-api-", 6);
  dataset = createPrivateDatasetFixture("hanshiru-vlm-api-images-");
  seedTask();
  writeTestPng(dataset.imagePath("doc", "001.png"));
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

describe("VLM relation candidate API", () => {
  it("returns a candidate from current client boxes without a saved revision", async () => {
    const response = await postCandidate(buildRequestBody(), async () =>
      Response.json({
        choices: [{ message: { content: '{"hasRelation":true,"relationTypeId":"rel-caption","confidence":0.71,"reason":"caption"}' } }],
      }),
    );
    const body = await response.json() as { candidate: { relationTypeIds: string[] }; promptPreview: { sourceBox: { text: string | null } } };

    expect(response.status).toBe(200);
    expect(body.candidate.relationTypeIds).toEqual(["rel-caption"]);
    expect(body.promptPreview.sourceBox.text).toBe("source");
    expect(getDatabase().query<{ count: number }, []>("SELECT COUNT(*) AS count FROM annotation_nodes").get()?.count).toBe(0);
  });

  it("returns a candidate and prompt preview without exposing endpoint or API key", async () => {
    const response = await postCandidate(buildRequestBody(), async () =>
      Response.json({
        choices: [{ message: { content: '{"hasRelation":true,"relationTypeId":"rel-caption","confidence":0.82,"reason":"caption"}' } }],
      }),
    );
    const text = await response.text();
    const body = JSON.parse(text) as { candidate: { relationTypeIds: string[] }; promptPreview: { imageDataUrl: string; systemPrompt: string; userPrompt: string; relationTypes: Array<{ id: string }> } };

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body.candidate.relationTypeIds).toEqual(["rel-caption"]);
    expect(body.promptPreview.imageDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(body.promptPreview.systemPrompt).toContain("VLM");
    expect(body.promptPreview.userPrompt).toContain("relationTypes");
    expect(body.promptPreview.relationTypes).toEqual([{ id: "rel-caption", name: "caption_of", descriptionMarkdown: "caption" }]);
    expect(text).not.toContain("test-secret-key");
    expect(text).not.toContain("http://vlm.test");
    expect(getDatabase().query<{ count: number }, []>("SELECT COUNT(*) AS count FROM annotation_nodes").get()?.count).toBe(0);
  });

  it("uses the current unsaved client boxes", async () => {
    const response = await postCandidate({ ...buildRequestBody(), boxes: [{ ...boxes[0], text: "changed on client" }, boxes[1]] }, async () =>
      Response.json({
        choices: [{ message: { content: '{"hasRelation":false,"relationTypeId":null,"confidence":0.4,"reason":"none"}' } }],
      }),
    );
    const body = await response.json() as { candidate: { hasRelation: boolean }; promptPreview: { sourceBox: { text: string | null } } };

    expect(response.status).toBe(200);
    expect(body.candidate.hasRelation).toBe(false);
    expect(body.promptPreview.sourceBox.text).toBe("changed on client");
  });

  it("returns 503 when the VLM endpoint is not configured", async () => {
    upsertSetting("vlm_relation_base_url", "", admin);
    const response = await postCandidate(buildRequestBody(), async () => Response.json({}));
    const body = await response.json() as { error: { code: string; reason: string } };

    expect(response.status).toBe(503);
    expect(body.error).toEqual({ code: "vlm_unavailable", reason: messagesByLocale.ja.vlmRelationUnavailable });
  });

  it("rejects box coordinates outside the normalized image range", async () => {
    const response = await postCandidate({ ...buildRequestBody(), boxes: [{ ...boxes[0], xyxyNormalized: [-0.1, 0.1, 0.3, 0.3] }, boxes[1]] }, async () => Response.json({}));
    const body = await response.json() as { error: { code: string; reason: string } };

    expect(response.status).toBe(400);
    expect(body.error).toEqual({ code: "invalid_annotations", reason: messagesByLocale.ja.invalidAnnotations });
  });
});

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

function buildRequestBody(): VlmRelationCandidateRequest {
  return {
    sourceBoxId: "source-box",
    targetBoxId: "target-box",
    imageWidth: 100,
    imageHeight: 100,
    boxes,
  };
}

async function postCandidate(body: unknown, fetchMock: FetchLike): Promise<Response> {
  return await POST({
    request: new Request("http://example.test/api/tasks/task-1/pages/task-page-1/vlm/relation-candidates", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    fetch: fetchMock,
    locals: { currentUser: annotator, locale: "ja", messages: messagesByLocale.ja },
    params: { taskId: "task-1", taskPageId: "task-page-1" },
  } as Parameters<typeof POST>[0]) as Response;
}
