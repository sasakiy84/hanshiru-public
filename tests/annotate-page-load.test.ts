import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { writeCandidateFixture } from "./helpers/candidate-files";
import { retrieveTaskEditorState, saveTaskPageState } from "../src/lib/server/repositories/task-state";
import { load } from "../src/routes/annotate/[taskId]/[taskPageId]/+page.server";
import type { AnnotationRelation, CurrentUser } from "../src/lib/types/domain";
import { createMigratedTestDatabase, type MigratedTestDatabase } from "./helpers/test-database";

const user: CurrentUser = { id: "user", loginId: "user", displayName: "User", role: "annotator", locale: "ja" };
const admin: CurrentUser = { ...user, role: "admin" };
let fixture: MigratedTestDatabase;

beforeEach(() => {
  fixture = createMigratedTestDatabase("hanshiru-page-load-");
  const now = new Date().toISOString();
  fixture.db.query("INSERT INTO users (id, login_id, display_name, role, password_hash, created_at, updated_at) VALUES ('user', 'user', 'User', 'annotator', 'hash', ?, ?)").run(now, now);
  fixture.db.query("INSERT INTO documents (id, folder_name, title, thumbnail_file_name, page_count) VALUES ('doc', 'doc', 'Document', '1.jpg', 2)").run();
  fixture.db.query("INSERT INTO document_pages (id, document_id, file_name, page_order, width, height) VALUES ('p1', 'doc', '1.jpg', 1, 100, 200), ('p2', 'doc', '2.jpg', 2, 100, 200)").run();
  fixture.db.query("INSERT INTO annotation_tasks (id, document_id, assignee_user_id, workflow_status, created_at, updated_at) VALUES ('task', 'doc', 'user', 'pending', ?, ?)").run(now, now);
  fixture.db.query("INSERT INTO annotation_task_pages (id, task_id, document_page_id, task_page_order, created_at) VALUES ('tp1', 'task', 'p1', 1, ?), ('tp2', 'task', 'p2', 2, ?)").run(now, now);
  fixture.db.query("INSERT INTO annotation_relation_types (id, name, color_main, sort_order, created_at, updated_at) VALUES ('rel', 'relation', '#000', 1, ?, ?)").run(now, now);
});

afterEach(() => fixture.cleanup());

describe("annotation page load", () => {
  it("builds editor endpoint URLs under the configured base path", async () => {
    const prefix = process.env.HANSHIRU_BASE_PATH ?? "";
    const result = await invokeLoad(new URL(`http://example.test${prefix}/annotate/task/tp1`));
    expect(result.saveUrl).toBe(`${prefix}/api/tasks/task/pages/tp1/annotations`);
    expect(result.targetNodesUrlTemplate).toBe(`${prefix}/api/tasks/task/pages/{taskPageId}/annotation-nodes`);
    expect(result.vlmGraphTypeCandidateUrl).toBe(`${prefix}/api/tasks/task/pages/tp1/vlm/graph-type-candidates`);
  });

  it("loads one consistent current editor state for an unsaved page", async () => {
    const result = await invokeLoad(new URL("http://example.test/annotate/task/tp1"));
    expect(result).toMatchObject({ documentTitle: "Document", latestSavedTaskPageId: null, stateVersion: 0, scopeFingerprint: expect.stringMatching(/^[0-9a-f]{64}$/), initiallyDirty: false });
    expect(result.documentState.boxes).toEqual([]);
    expect(result.relations).toEqual([]);
  });

  it("selects the highest numbered saved page regardless of save time", async () => {
    fixture.db.query("UPDATE annotation_task_pages SET last_saved_at = '2026-01-01T00:00:00.000Z'").run();
    const tied = await invokeLoad(new URL("http://example.test/annotate/task/tp1"));
    expect(tied.latestSavedTaskPageId).toBe("tp2");

    fixture.db.query("UPDATE annotation_task_pages SET last_saved_at = '2026-01-02T00:00:00.000Z' WHERE id = 'tp1'").run();
    const savedEarlierPage = await invokeLoad(new URL("http://example.test/annotate/task/tp1"));
    expect(savedEarlierPage.latestSavedTaskPageId).toBe("tp2");

    fixture.db.query("UPDATE annotation_task_pages SET last_saved_at = NULL WHERE id = 'tp2'").run();
    const unsavedLaterPage = await invokeLoad(new URL("http://example.test/annotate/task/tp1"));
    expect(unsavedLaterPage.latestSavedTaskPageId).toBe("tp1");
  });

  it("loads incident cross-page relations with remote endpoint summaries", async () => {
    const p2 = retrieveTaskEditorState("task", "tp2", user, fixture.db);
    const p2Saved = saveTaskPageState("task", "tp2", user, { contractVersion: 2, baseStateVersion: 0, baseScopeFingerprint: p2.scopeFingerprint, boxes: [{ boxId: "remote", xyxyNormalized: [0.1, 0.1, 0.2, 0.2], categoryIds: [], confidence: 1, text: "Remote" }], groups: [], relations: [] }, fixture.db);
    const p1 = retrieveTaskEditorState("task", "tp1", user, fixture.db);
    saveTaskPageState("task", "tp1", user, { contractVersion: 2, baseStateVersion: p2Saved.stateVersion, baseScopeFingerprint: p1.scopeFingerprint, boxes: [{ boxId: "local", xyxyNormalized: [0.2, 0.2, 0.3, 0.3], categoryIds: [], confidence: 1, text: null }], groups: [], relations: [{ relationId: "cross", relationTypeIds: ["rel"], source: { taskPageId: "tp1", nodeType: "box", nodeId: "local" }, target: { taskPageId: "tp2", nodeType: "box", nodeId: "remote" } }] }, fixture.db);

    const result = await invokeLoad(new URL("http://example.test/annotate/task/tp1"));
    expect(result.relations[0].relationId).toBe("cross");
    expect(result.remoteNodeSummaries[0]).toMatchObject({
      taskPageOrder: 2,
      label: "Remote",
      preview: {
        imageUrl: "/media/documents/doc/2.jpg",
        imageWidth: 100,
        imageHeight: 200,
        xyxyNormalized: [0.1, 0.1, 0.2, 0.2],
      },
    });
    expect(result.targetPageSummaries).toEqual([
      expect.objectContaining({ taskPage: { id: "tp1", fileName: "1.jpg", taskPageOrder: 1 }, imageUrl: "/media/documents/doc/1.jpg", boxCount: 1 }),
      expect.objectContaining({ taskPage: { id: "tp2", fileName: "2.jpg", taskPageOrder: 2 }, imageUrl: "/media/documents/doc/2.jpg", boxCount: 1 })
    ]);
  });

  it("loads a remote group preview from the bounds of nested members", async () => {
    const p2 = retrieveTaskEditorState("task", "tp2", user, fixture.db);
    const p2Saved = saveTaskPageState("task", "tp2", user, {
      contractVersion: 2,
      baseStateVersion: 0,
      baseScopeFingerprint: p2.scopeFingerprint,
      boxes: [
        { boxId: "first", xyxyNormalized: [0.1, 0.2, 0.3, 0.4], categoryIds: [], confidence: 1, text: null },
        { boxId: "second", xyxyNormalized: [0.6, 0.5, 0.8, 0.9], categoryIds: [], confidence: 1, text: null },
      ],
      groups: [
        { groupId: "inner", groupTypeIds: [], members: [{ memberId: "m1", memberType: "box", memberBoxId: "first", memberOrder: 0 }] },
        { groupId: "outer", groupTypeIds: [], members: [
          { memberId: "m2", memberType: "group", memberGroupId: "inner", memberOrder: 0 },
          { memberId: "m3", memberType: "box", memberBoxId: "second", memberOrder: 1 },
        ] },
      ],
      relations: [],
    }, fixture.db);
    const p1 = retrieveTaskEditorState("task", "tp1", user, fixture.db);
    saveTaskPageState("task", "tp1", user, {
      contractVersion: 2,
      baseStateVersion: p2Saved.stateVersion,
      baseScopeFingerprint: p1.scopeFingerprint,
      boxes: [{ boxId: "local", xyxyNormalized: [0.2, 0.2, 0.3, 0.3], categoryIds: [], confidence: 1, text: null }],
      groups: [],
      relations: [{ relationId: "cross-group", relationTypeIds: ["rel"], source: { taskPageId: "tp1", nodeType: "box", nodeId: "local" }, target: { taskPageId: "tp2", nodeType: "group", nodeId: "outer" } }],
    }, fixture.db);

    const result = await invokeLoad(new URL("http://example.test/annotate/task/tp1"));
    expect(result.remoteNodeSummaries[0]).toMatchObject({
      label: "outer",
      preview: {
        imageUrl: "/media/documents/doc/2.jpg",
        imageWidth: 100,
        imageHeight: 200,
      },
    });
    expect(result.remoteNodeSummaries[0].preview?.xyxyNormalized).toEqual([
      expect.closeTo(0.1),
      expect.closeTo(0.2),
      expect.closeTo(0.8),
      expect.closeTo(0.9),
    ]);
  });

  it("loads box_json rectangles as an unsaved draft and keeps the saved baseline empty", async () => {
    const now = new Date().toISOString();
    writeCandidateFixture({ importSourceId: "source", documentPageId: "p1", rawPayload: { documentFolder: "doc", pageFileName: "1.jpg", imageWidth: 100, imageHeight: 200, boxes: [{ boxId: "a", xyxyNormalized: [0.1, 0.1, 0.2, 0.2], categoryIds: [], confidence: 1, text: null }, { boxId: "b", xyxyNormalized: [0.3, 0.3, 0.4, 0.4], categoryIds: [], confidence: 1, text: null }] } }, fixture.db);

    const result = await invokeLoad(new URL("http://example.test/annotate/task/tp1?importSourceId=source&loadImport=1"));
    expect(result.initiallyDirty).toBe(true);
    expect(result.documentState.boxes.map((box: { boxId: string }) => box.boxId)).toEqual(["a", "b"]);
    expect(result.relations).toEqual([]);
    expect(result.savedPageState.boxes).toEqual([]);
  });

  it("preserves valid cross-page relations during import and reports only removed endpoints", async () => {
    const remote = retrieveTaskEditorState("task", "tp2", user, fixture.db);
    const remoteSaved = saveTaskPageState("task", "tp2", user, { contractVersion: 2, baseStateVersion: 0, baseScopeFingerprint: remote.scopeFingerprint, boxes: [{ boxId: "remote", xyxyNormalized: [0.1, 0.1, 0.2, 0.2], categoryIds: [], confidence: 1, text: null }], groups: [], relations: [] }, fixture.db);
    const local = retrieveTaskEditorState("task", "tp1", user, fixture.db);
    saveTaskPageState("task", "tp1", user, { contractVersion: 2, baseStateVersion: remoteSaved.stateVersion, baseScopeFingerprint: local.scopeFingerprint, boxes: [{ boxId: "keep", xyxyNormalized: [0.1, 0.1, 0.2, 0.2], categoryIds: [], confidence: 1, text: null }, { boxId: "remove", xyxyNormalized: [0.3, 0.3, 0.4, 0.4], categoryIds: [], confidence: 1, text: null }], groups: [], relations: [{ relationId: "kept", relationTypeIds: ["rel"], source: { taskPageId: "tp1", nodeType: "box", nodeId: "keep" }, target: { taskPageId: "tp2", nodeType: "box", nodeId: "remote" } }, { relationId: "removed", relationTypeIds: ["rel"], source: { taskPageId: "tp1", nodeType: "box", nodeId: "remove" }, target: { taskPageId: "tp2", nodeType: "box", nodeId: "remote" } }] }, fixture.db);
    const now = new Date().toISOString();
    writeCandidateFixture({ importSourceId: "source", documentPageId: "p1", rawPayload: { boxes: [{ boxId: "keep", xyxyNormalized: [0.1, 0.1, 0.2, 0.2], categoryIds: [], confidence: 1, text: null }] } }, fixture.db);

    const result = await invokeLoad(new URL("http://example.test/annotate/task/tp1?importSourceId=source&loadImport=1"));
    expect(result.relations.map((relation: AnnotationRelation) => relation.relationId)).toEqual(["kept"]);
    expect(result.importRelationImpact).toEqual({ count: 1, pageFileNames: ["2.jpg"] });
  });
});

async function invokeLoad(url: URL) {
  const result = await load({ locals: { currentUser: user, locale: "ja", messages: messagesByLocale.ja }, params: { taskId: "task", taskPageId: "tp1" }, url } as Parameters<typeof load>[0]);
  return result as Exclude<typeof result, void>;
}
