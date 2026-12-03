import {
  mkdirSync,
  readFileSync,
  symlinkSync,
  truncateSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { createCanvas } from "canvas";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isHttpError } from "@sveltejs/kit";
import {
  categoriesWithCandidateLabels,
  listCategories,
  listImportSourcesForPage,
  readImportCandidateForPage,
} from "../src/lib/server/repositories";
import {
  createMigratedTestDatabase,
  type MigratedTestDatabase,
} from "./helpers/test-database";
import { writeCandidateFixture } from "./helpers/candidate-files";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { POST as saveAnnotations } from "../src/routes/api/tasks/[taskId]/pages/[taskPageId]/annotations/+server";
import { retrieveTaskEditorState } from "../src/lib/server/repositories/task-state";
import type { CurrentUser } from "../src/lib/types/domain";
import { createPrivateDatasetFixture, type PrivateDatasetFixture } from "./helpers/private-dataset";

let fixture: MigratedTestDatabase;
let dataset: PrivateDatasetFixture;
let path: string;
const user: CurrentUser = {
  id: "user",
  loginId: "user",
  displayName: "User",
  role: "annotator",
  locale: "ja",
};
const box = {
  xyxyNormalized: [0.1, 0.1, 0.5, 0.5],
  categoryIds: ["title", "unknown"],
};

beforeEach(() => {
  dataset = createPrivateDatasetFixture("hanshiru-candidate-images-");
  writeFileSync(dataset.imagePath("doc", "001.jpeg"), createCanvas(100, 200).toBuffer("image/jpeg"));
  fixture = createMigratedTestDatabase("hanshiru-candidates-");
  const db = fixture.db;
  const now = new Date().toISOString();
  db.query(
    "INSERT INTO users (id, login_id, display_name, role, password_hash, created_at, updated_at) VALUES ('user', 'user', 'User', 'annotator', 'hash', ?, ?)",
  ).run(now, now);
  db.query(
    "INSERT INTO documents (id, folder_name, title, thumbnail_file_name, page_count) VALUES ('doc', 'doc', 'Document', '001.jpeg', 1)",
  ).run();
  db.query(
    "INSERT INTO document_pages (id, document_id, file_name, page_order, width, height) VALUES ('page', 'doc', '001.jpeg', 1, 100, 200)",
  ).run();
  db.query(
    "INSERT INTO annotation_categories (id, name, color_main, color_background, color_text, sort_order, created_at, updated_at) VALUES ('cat-title', 'title', '#000', '#fff', '#111', 1, ?, ?)",
  ).run(now, now);
  path = writeCandidateFixture(
    {
      importSourceId: "source",
      documentPageId: "page",
      rawPayload: { boxes: [box] },
    },
    db,
  );
});
afterEach(() => { dataset.cleanup(); fixture.cleanup(); });

function readCandidate() {
  const candidate = readImportCandidateForPage("source", "page", fixture.db);
  if (candidate === null) throw new Error("Candidate was not found");
  return candidate;
}

describe("shared candidate files", () => {
  it("resolves labels for display without storing candidates or unknown categories", () => {
    const before = readFileSync(path, "utf8");
    const candidate = readCandidate();
    expect(candidate.document.boxes[0].categoryIds).toEqual([
      "cat-title",
      "unknown",
    ]);
    expect(candidate.document.imageWidth).toBe(100);
    expect(candidate.document.imageHeight).toBe(200);
    const categories = categoriesWithCandidateLabels(
      listCategories(fixture.db),
      candidate.document,
    );
    expect(categories.find((item) => item.id === "unknown")).toMatchObject({
      name: "unknown",
      isSelectable: false,
    });
    expect(
      fixture.db
        .query("SELECT COUNT(*) AS count FROM sqlite_master WHERE name = 'annotation_import_snapshots'")
        .get(),
    ).toEqual({ count: 0 });
    expect(
      fixture.db
        .query("SELECT COUNT(*) AS count FROM annotation_categories")
        .get(),
    ).toEqual({ count: 1 });
    expect(readFileSync(path, "utf8")).toBe(before);
  });

  it("uses stable generated IDs when the shared JSON omits IDs", () => {
    expect(readCandidate().document.boxes).toEqual(
      readCandidate().document.boxes,
    );
  });

  it("reads file updates immediately and distinguishes empty candidates from missing files", () => {
    expect(listImportSourcesForPage("page", fixture.db).map((source) => source.id)).toEqual(["source"]);
    writeFileSync(path, JSON.stringify({ boxes: [] }));
    expect(readCandidate().document.boxes).toEqual([]);
    expect(listImportSourcesForPage("page", fixture.db)).toHaveLength(1);
    unlinkSync(path);
    expect(readImportCandidateForPage("source", "page", fixture.db)).toBeNull();
    expect(listImportSourcesForPage("page", fixture.db)).toEqual([]);
  });

  it.each([
    "{",
    "{}",
    '{"boxes":[{}]}',
    JSON.stringify({ boxes: [{ ...box, xyxyNormalized: [0, 0, 2, 2] }] }),
    JSON.stringify({ boxes: [{ ...box, categoryIds: [42] }] }),
  ])("rejects malformed candidate JSON %s", (text) => {
    writeFileSync(path, text);
    let caught: unknown;
    try {
      readCandidate();
    } catch (error) {
      caught = error;
    }
    expect(isHttpError(caught, 400)).toBe(true);
  });

  it("rejects oversized files before reading their contents", () => {
    truncateSync(path, 32 * 1024 * 1024 + 1);
    expect(() => readCandidate()).toThrow();
  });

  it("rejects file and document-directory symlinks that escape the source root", () => {
    const outside = join(fixture.directory, "outside.json");
    writeFileSync(outside, JSON.stringify({ boxes: [] }));
    unlinkSync(path);
    symlinkSync(outside, path);
    expect(listImportSourcesForPage("page", fixture.db)).toEqual([]);
    expect(() => readCandidate()).toThrow();
    const outsideDirectory = join(fixture.directory, "outside-doc");
    mkdirSync(outsideDirectory);
    writeFileSync(join(outsideDirectory, "001.json"), "{}");
    fixture.db
      .query(
        "UPDATE documents SET folder_name = 'outside-link' WHERE id = 'doc'",
      )
      .run();
    symlinkSync(outsideDirectory, join(dirname(dirname(path)), "outside-link"));
    expect(() => readCandidate()).toThrow();
  });

  it("rejects saving unknown labels without changing the task or registering categories", async () => {
    const db = fixture.db;
    const now = new Date().toISOString();
    db.query(
      "INSERT INTO annotation_tasks (id, document_id, assignee_user_id, workflow_status, created_at, updated_at) VALUES ('task', 'doc', 'user', 'pending', ?, ?)",
    ).run(now, now);
    db.query(
      "INSERT INTO annotation_task_pages (id, task_id, document_page_id, task_page_order, created_at) VALUES ('tp', 'task', 'page', 1, ?)",
    ).run(now);
    const initial = retrieveTaskEditorState("task", "tp", user, db);
    const response = await saveAnnotations({
      request: new Request(
        "http://example.test/api/tasks/task/pages/tp/annotations",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            contractVersion: 2,
            baseStateVersion: initial.stateVersion,
            baseScopeFingerprint: initial.scopeFingerprint,
            boxes: readCandidate().document.boxes,
            groups: [],
            relations: [],
          }),
        },
      ),
      params: { taskId: "task", taskPageId: "tp" },
      locals: { currentUser: user, messages: messagesByLocale.ja },
      fetch: globalThis.fetch,
    } as Parameters<typeof saveAnnotations>[0]);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: {
        code: "unknown_categories",
        reason: messagesByLocale.ja.unknownAnnotationCategories,
      },
    });
    expect(retrieveTaskEditorState("task", "tp", user, db)).toEqual(initial);
    expect(
      db.query("SELECT COUNT(*) AS count FROM annotation_categories").get(),
    ).toEqual({ count: 1 });
  });
});
