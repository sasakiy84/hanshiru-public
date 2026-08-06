import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AnnotationStateConflictError, retrieveCrossPageRelationVlmTarget, retrieveTaskEditorState, retrieveTaskRelations, saveTaskPageState } from "../src/lib/server/repositories/task-state";
import type { AnnotationSaveRequest, CurrentUser } from "../src/lib/types/domain";
import { createMigratedTestDatabase, type MigratedTestDatabase } from "./helpers/test-database";

const annotator: CurrentUser = { id: "annotator", loginId: "annotator", displayName: "Annotator", role: "annotator", locale: "ja" };
let fixture: MigratedTestDatabase;

beforeEach(() => {
  fixture = createMigratedTestDatabase("hanshiru-current-state-", 6);
  const now = new Date().toISOString();
  fixture.db.query("INSERT INTO users (id, login_id, display_name, role, password_hash, created_at, updated_at) VALUES (?, ?, ?, 'annotator', 'hash', ?, ?)").run(annotator.id, annotator.loginId, annotator.displayName, now, now);
  fixture.db.query("INSERT INTO documents (id, folder_name, title, thumbnail_file_name, page_count) VALUES ('doc', 'doc', 'Document', '1.jpg', 3)").run();
  fixture.db.query("INSERT INTO document_pages (id, document_id, file_name, page_order, width, height) VALUES ('page-1', 'doc', '1.jpg', 1, 100, 200), ('page-2', 'doc', '2.jpg', 2, 100, 200), ('page-3', 'doc', '3.jpg', 3, 100, 200)").run();
  fixture.db.query("INSERT INTO annotation_tasks (id, document_id, assignee_user_id, workflow_status, created_at, updated_at) VALUES ('task', 'doc', ?, 'pending', ?, ?)").run(annotator.id, now, now);
  fixture.db.query("INSERT INTO annotation_task_pages (id, task_id, document_page_id, task_page_order, created_at) VALUES ('tp-1', 'task', 'page-1', 1, ?), ('tp-2', 'task', 'page-2', 2, ?), ('tp-3', 'task', 'page-3', 3, ?)").run(now, now, now);
  fixture.db.query("INSERT INTO annotation_relation_types (id, name, color_main, sort_order, created_at, updated_at) VALUES ('rel', 'points to', '#000', 1, ?, ?)").run(now, now);
  fixture.db.query("INSERT INTO annotation_group_types (id, name, color_main, sort_order, created_at, updated_at) VALUES ('group', 'group', '#000', 1, ?, ?)").run(now, now);
  fixture.db.query("INSERT INTO annotation_categories (id, name, color_main, color_background, color_text, sort_order, created_at, updated_at) VALUES ('cat', 'category', '#000', '#fff', '#000', 1, ?, ?)").run(now, now);
});

afterEach(() => fixture.cleanup());

describe("mutable task graph repository", () => {
  it("treats an empty unsaved page as a first save and later identical saves as unchanged", () => {
    const initial = retrieveTaskEditorState("task", "tp-1", annotator, fixture.db);
    const first = saveTaskPageState("task", "tp-1", annotator, request(initial.stateVersion, initial.scopeFingerprint), fixture.db);
    const second = saveTaskPageState("task", "tp-1", annotator, request(first.stateVersion, first.scopeFingerprint), fixture.db);

    expect(first).toMatchObject({ unchanged: false, stateVersion: 1 });
    expect(second).toEqual({ ...first, unchanged: true });
    expect(fixture.db.query<{ workflow_status: string; annotation_state_version: number }, []>("SELECT workflow_status, annotation_state_version FROM annotation_tasks WHERE id = 'task'").get()).toEqual({ workflow_status: "in_progress", annotation_state_version: 1 });
  });

  it("treats a semantically identical normalized payload as unchanged", () => {
    const initial = retrieveTaskEditorState("task", "tp-1", annotator, fixture.db);
    const firstRequest = request(initial.stateVersion, initial.scopeFingerprint, "box");
    firstRequest.boxes[0].xyxyNormalized = [0.8, -0.1, 0.2, 1.2];
    firstRequest.boxes[0].categoryIds = ["cat", "cat"];
    firstRequest.boxes[0].text = "";
    const first = saveTaskPageState("task", "tp-1", annotator, firstRequest, fixture.db);
    const retry = request(initial.stateVersion, initial.scopeFingerprint, "box");
    retry.boxes[0].xyxyNormalized = [0.2, 0, 0.8, 1];

    const second = saveTaskPageState("task", "tp-1", annotator, retry, fixture.db);

    expect(second).toEqual({ ...first, unchanged: true });
  });

  it("safely reapplies a stale save when only another page changed", () => {
    const page1 = retrieveTaskEditorState("task", "tp-1", annotator, fixture.db);
    const page2 = retrieveTaskEditorState("task", "tp-2", annotator, fixture.db);
    const savedPage2 = saveTaskPageState("task", "tp-2", annotator, request(page2.stateVersion, page2.scopeFingerprint, "remote"), fixture.db);

    const result = saveTaskPageState("task", "tp-1", annotator, request(page1.stateVersion, page1.scopeFingerprint, "local", [{
      relationId: "cross",
      relationTypeIds: ["rel"],
      source: { taskPageId: "tp-1", nodeType: "box", nodeId: "local" },
      target: { taskPageId: "tp-2", nodeType: "box", nodeId: "remote" }
    }]), fixture.db);

    expect(savedPage2.stateVersion).toBe(1);
    expect(result).toMatchObject({ unchanged: false, stateVersion: 2 });
    expect(retrieveTaskRelations("task", fixture.db)).toHaveLength(1);
  });

  it("treats a lost-response retry with reordered relation object keys as unchanged", () => {
    const page2 = retrieveTaskEditorState("task", "tp-2", annotator, fixture.db);
    const savedPage2 = saveTaskPageState("task", "tp-2", annotator, request(page2.stateVersion, page2.scopeFingerprint, "remote"), fixture.db);
    const page1 = retrieveTaskEditorState("task", "tp-1", annotator, fixture.db);
    const relation = {
      relationId: "cross",
      relationTypeIds: ["rel"],
      source: { taskPageId: "tp-1", nodeType: "box" as const, nodeId: "local" },
      target: { taskPageId: "tp-2", nodeType: "box" as const, nodeId: "remote" }
    };
    const firstRequest = request(savedPage2.stateVersion, page1.scopeFingerprint, "local", [relation]);
    const first = saveTaskPageState("task", "tp-1", annotator, firstRequest, fixture.db);
    const reorderedRelation = {
      target: { nodeId: "remote", nodeType: "box" as const, taskPageId: "tp-2" },
      source: { nodeId: "local", nodeType: "box" as const, taskPageId: "tp-1" },
      relationTypeIds: ["rel"],
      relationId: "cross"
    };
    const retry = saveTaskPageState(
      "task",
      "tp-1",
      annotator,
      request(savedPage2.stateVersion, page1.scopeFingerprint, "local", [reorderedRelation]),
      fixture.db
    );

    expect(retry).toEqual({ ...first, unchanged: true });
    expect(retrieveTaskEditorState("task", "tp-1", annotator, fixture.db).stateVersion).toBe(first.stateVersion);
  });

  it("rejects a stale save after the same page scope changed before endpoint validation", () => {
    const initial = retrieveTaskEditorState("task", "tp-1", annotator, fixture.db);
    saveTaskPageState("task", "tp-1", annotator, request(0, initial.scopeFingerprint, "saved"), fixture.db);

    const stale = request(0, initial.scopeFingerprint, "stale");
    stale.relations.push({
      relationId: "missing-endpoint",
      relationTypeIds: ["rel"],
      source: { taskPageId: "tp-1", nodeType: "box", nodeId: "stale" },
      target: { taskPageId: "tp-2", nodeType: "box", nodeId: "missing" }
    });

    expect(() => saveTaskPageState("task", "tp-1", annotator, stale, fixture.db)).toThrow(AnnotationStateConflictError);
    expect(retrieveTaskEditorState("task", "tp-1", annotator, fixture.db).page.boxes[0].boxId).toBe("saved");
  });

  it("preserves a relation that is not incident to the saved page", () => {
    const p2 = retrieveTaskEditorState("task", "tp-2", annotator, fixture.db);
    const p2Saved = saveTaskPageState("task", "tp-2", annotator, request(0, p2.scopeFingerprint, "p2"), fixture.db);
    const p3 = retrieveTaskEditorState("task", "tp-3", annotator, fixture.db);
    saveTaskPageState("task", "tp-3", annotator, request(p2Saved.stateVersion, p3.scopeFingerprint, "p3", [{
      relationId: "remote-only", relationTypeIds: ["rel"],
      source: { taskPageId: "tp-2", nodeType: "box", nodeId: "p2" },
      target: { taskPageId: "tp-3", nodeType: "box", nodeId: "p3" }
    }]), fixture.db);
    const p1 = retrieveTaskEditorState("task", "tp-1", annotator, fixture.db);
    saveTaskPageState("task", "tp-1", annotator, request(p1.stateVersion, p1.scopeFingerprint, "p1"), fixture.db);

    expect(retrieveTaskRelations("task", fixture.db).map((relation) => relation.relationId)).toEqual(["remote-only"]);
  });

  it("resolves both saved cross-page endpoints from one versioned repository snapshot", () => {
    const page2 = retrieveTaskEditorState("task", "tp-2", annotator, fixture.db);
    const savedPage2 = saveTaskPageState("task", "tp-2", annotator, request(page2.stateVersion, page2.scopeFingerprint, "remote"), fixture.db);
    const page1 = retrieveTaskEditorState("task", "tp-1", annotator, fixture.db);
    const savedPage1 = saveTaskPageState("task", "tp-1", annotator, request(savedPage2.stateVersion, page1.scopeFingerprint, "local", [{
      relationId: "cross-vlm",
      relationTypeIds: ["rel"],
      source: { taskPageId: "tp-1", nodeType: "box", nodeId: "local" },
      target: { taskPageId: "tp-2", nodeType: "box", nodeId: "remote" }
    }]), fixture.db);

    const target = retrieveCrossPageRelationVlmTarget(
      "task",
      "tp-1",
      "cross-vlm",
      savedPage1.stateVersion,
      annotator,
      fixture.db,
    );

    expect(target).toMatchObject({
      stateVersion: savedPage1.stateVersion,
      relation: { relationId: "cross-vlm" },
      source: { taskPage: { id: "tp-1" }, page: { boxes: [{ boxId: "local" }] } },
      target: { taskPage: { id: "tp-2" }, page: { boxes: [{ boxId: "remote" }] } },
    });
    expect(() => retrieveCrossPageRelationVlmTarget(
      "task",
      "tp-1",
      "cross-vlm",
      savedPage1.stateVersion - 1,
      annotator,
      fixture.db,
    )).toThrow(AnnotationStateConflictError);
    try {
      retrieveCrossPageRelationVlmTarget(
        "task",
        "tp-3",
        "cross-vlm",
        savedPage1.stateVersion,
        annotator,
        fixture.db,
      );
      expect.unreachable("A non-incident page must not resolve the relation.");
    } catch (caught) {
      expect(caught).toMatchObject({
        status: 400,
        body: { message: "Relation is not a cross-page relation in this page scope." },
      });
    }
  });
});

function request(baseStateVersion: number, baseScopeFingerprint: string, boxId?: string, relations: AnnotationSaveRequest["relations"] = []): AnnotationSaveRequest {
  return {
    contractVersion: 2,
    baseStateVersion,
    baseScopeFingerprint,
    boxes: boxId === undefined ? [] : [{ boxId, xyxyNormalized: [0.1, 0.1, 0.2, 0.2], categoryIds: ["cat"], confidence: 1, text: null }],
    groups: [],
    relations
  };
}
