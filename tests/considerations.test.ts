import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { emptyConsiderationFingerprint, parseConsiderationResponse } from "../src/lib/annotation/considerations";
import { ConsiderationConflictError, listConsiderations, listTaskConsiderationCounts, retrieveBoxConsideration, updateBoxConsideration } from "../src/lib/server/repositories/considerations";
import { retrieveTaskEditorState, saveTaskPageState } from "../src/lib/server/repositories/task-state";
import { load as loadConsiderations } from "../src/routes/considerations/+page.server";
import { PUT } from "../src/routes/api/tasks/[taskId]/pages/[taskPageId]/boxes/[boxId]/consideration/+server";
import type { CurrentUser } from "../src/lib/types/domain";
import { createMigratedTestDatabase, type MigratedTestDatabase } from "./helpers/test-database";

const owner: CurrentUser = { id: "owner", loginId: "owner", displayName: "Owner", role: "annotator", locale: "ja" };
const other: CurrentUser = { ...owner, id: "other", loginId: "other", displayName: "Other" };
const admin: CurrentUser = { ...owner, id: "admin", loginId: "admin", displayName: "Admin", role: "admin" };
let fixture: MigratedTestDatabase;

beforeEach(() => {
  fixture = createMigratedTestDatabase("hanshiru-considerations-");
  const now = new Date().toISOString();
  for (const user of [owner, other, admin]) fixture.db.query("INSERT INTO users (id, login_id, display_name, role, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, 'hash', ?, ?)").run(user.id, user.loginId, user.displayName, user.role, now, now);
  fixture.db.run("INSERT INTO documents (id, folder_name, title, thumbnail_file_name, page_count) VALUES ('doc', 'doc', 'Book', '1.jpg', 1)");
  fixture.db.run("INSERT INTO document_pages (id, document_id, file_name, page_order, width, height) VALUES ('image', 'doc', '1.jpg', 1, 100, 200)");
  for (const user of [owner, other]) {
    fixture.db.query("INSERT INTO annotation_tasks (id, document_id, assignee_user_id, workflow_status, created_at, updated_at) VALUES (?, 'doc', ?, 'in_progress', ?, ?)").run(user.id, user.id, now, now);
    fixture.db.query("INSERT INTO annotation_task_pages (id, task_id, document_page_id, task_page_order, created_at) VALUES (?, ?, 'image', 1, ?)").run(user.id, user.id, now);
    fixture.db.query("INSERT INTO annotation_nodes (annotation_task_page_id, node_type, node_id, node_order, x1_normalized, y1_normalized, x2_normalized, y2_normalized, confidence, text) VALUES (?, 'box', 'box', 0, 0.1, 0.2, 0.4, 0.6, 1, 'Original text')").run(user.id);
  }
});
afterEach(() => fixture.cleanup());

describe("box considerations", () => {
  it("records a blank memo on a completed task and preserves the original creator and annotations when another authorized user edits it", () => {
    fixture.db.run("UPDATE annotation_tasks SET workflow_status = 'reviewed' WHERE id = 'owner'");
    const before = retrieveTaskEditorState("owner", "owner", owner, fixture.db);
    const taskBefore = fixture.db.query("SELECT * FROM annotation_tasks WHERE id = 'owner'").get();
    const registered = updateBoxConsideration("owner", "owner", "box", owner, { memo: "", baseFingerprint: emptyConsiderationFingerprint }, fixture.db);
    expect(registered).toMatchObject({ memo: "", createdByUserId: "owner", createdByDisplayName: "Owner" });
    if (registered === null) throw new Error("Expected a registered consideration.");
    const updated = updateBoxConsideration("owner", "owner", "box", admin, { memo: "Discuss this\nnext week", baseFingerprint: registered.fingerprint }, fixture.db);
    expect(updated).toMatchObject({ memo: "Discuss this\nnext week", createdByUserId: "owner", createdAt: registered.createdAt });
    expect(retrieveTaskEditorState("owner", "owner", owner, fixture.db)).toEqual(before);
    expect(fixture.db.query("SELECT * FROM annotation_tasks WHERE id = 'owner'").get()).toEqual(taskBefore);
    expect(parseConsiderationResponse({ consideration: updated }, "box")).toEqual({ consideration: updated });
  });

  it("preserves the latest memo through ordinary annotation saves and removes it when the box is deleted", () => {
    const registered = updateBoxConsideration("owner", "owner", "box", owner, { memo: "Keep this", baseFingerprint: emptyConsiderationFingerprint }, fixture.db);
    const state = retrieveTaskEditorState("owner", "owner", owner, fixture.db);
    const boxes = state.page.boxes.map((box) => ({ ...box, text: "Changed annotation text" }));
    const saved = saveTaskPageState("owner", "owner", owner, { contractVersion: 2, baseStateVersion: state.stateVersion, baseScopeFingerprint: state.scopeFingerprint, boxes, groups: [], relations: [] }, fixture.db);
    expect(retrieveBoxConsideration("owner", "owner", "box", owner, fixture.db)).toEqual(registered);
    saveTaskPageState("owner", "owner", owner, { contractVersion: 2, baseStateVersion: saved.stateVersion, baseScopeFingerprint: saved.scopeFingerprint, boxes: [], groups: [], relations: [] }, fixture.db);
    expect(listConsiderations(owner, { page: 1, taskId: null }, fixture.db)).toEqual({ entries: [], total: 0 });
  });

  it("checks task ownership, parent IDs, and the node type before updating", () => {
    expect(() => updateBoxConsideration("owner", "owner", "box", other, { memo: "Wrong user", baseFingerprint: "none" }, fixture.db)).toThrow(expect.objectContaining({ status: 403 }));
    expect(() => updateBoxConsideration("owner", "other", "box", owner, { memo: "Wrong page", baseFingerprint: "none" }, fixture.db)).toThrow(expect.objectContaining({ status: 404 }));
    fixture.db.run("INSERT INTO annotation_nodes (annotation_task_page_id, node_type, node_id, node_order) VALUES ('owner', 'group', 'group', 1)");
    expect(() => updateBoxConsideration("owner", "owner", "group", owner, { memo: "Wrong node", baseFingerprint: "none" }, fixture.db)).toThrow(expect.objectContaining({ status: 404 }));
    expect(retrieveBoxConsideration("owner", "owner", "box", owner, fixture.db)).toBeNull();
  });

  it("rejects conflicting edits and removals but accepts a lost-response retry without changing registration metadata", () => {
    const first = updateBoxConsideration("owner", "owner", "box", owner, { memo: "First", baseFingerprint: "none" }, fixture.db);
    if (first === null) throw new Error("Expected a registered consideration.");
    const second = updateBoxConsideration("owner", "owner", "box", admin, { memo: "Second", baseFingerprint: first.fingerprint }, fixture.db);
    expect(() => updateBoxConsideration("owner", "owner", "box", owner, { memo: "Stale", baseFingerprint: first.fingerprint }, fixture.db)).toThrow(ConsiderationConflictError);
    expect(() => updateBoxConsideration("owner", "owner", "box", owner, { memo: null, baseFingerprint: first.fingerprint }, fixture.db)).toThrow(ConsiderationConflictError);
    expect(updateBoxConsideration("owner", "owner", "box", admin, { memo: "Second", baseFingerprint: first.fingerprint }, fixture.db)).toEqual(second);
    if (second === null) throw new Error("Expected a registered consideration.");
    expect(updateBoxConsideration("owner", "owner", "box", owner, { memo: null, baseFingerprint: second.fingerprint }, fixture.db)).toBeNull();
  });

  it("lists only the assignee's task records for annotators and all task records for administrators", () => {
    expect(listTaskConsiderationCounts(admin, fixture.db).size).toBe(0);
    for (const user of [owner, other]) updateBoxConsideration(user.id, user.id, "box", user, { memo: user.id, baseFingerprint: "none" }, fixture.db);
    expect(listConsiderations(owner, { page: 1, taskId: null }, fixture.db).entries.map((entry) => entry.taskId)).toEqual(["owner"]);
    expect(listConsiderations(other, { page: 1, taskId: null }, fixture.db).entries.map((entry) => entry.taskId)).toEqual(["other"]);
    expect(listConsiderations(admin, { page: 1, taskId: null }, fixture.db).total).toBe(2);
    expect(listConsiderations(admin, { page: 2, taskId: null }, fixture.db).entries).toEqual([]);
    expect(Object.fromEntries(listTaskConsiderationCounts(owner, fixture.db))).toEqual({ owner: 1 });
    expect(Object.fromEntries(listTaskConsiderationCounts(admin, fixture.db))).toEqual({ owner: 1, other: 1 });
    expect(listConsiderations(admin, { page: 1, taskId: "other" }, fixture.db).entries.map((entry) => entry.taskId)).toEqual(["other"]);
    expect(() => listConsiderations(owner, { page: 1, taskId: "other" }, fixture.db)).toThrow(expect.objectContaining({ status: 403 }));
    expect(() => listConsiderations(admin, { page: 1, taskId: "missing" }, fixture.db)).toThrow(expect.objectContaining({ status: 404 }));
  });
});

describe("consideration list filters", () => {
  it("counts and paginates only the requested task, including registrations with blank memos", async () => {
    for (const user of [owner, other]) updateBoxConsideration(user.id, user.id, "box", user, { memo: "", baseFingerprint: "none" }, fixture.db);
    for (let index = 0; index < 50; index += 1) {
      fixture.db.query(`INSERT INTO annotation_nodes (annotation_task_page_id, node_type, node_id, node_order,
        x1_normalized, y1_normalized, x2_normalized, y2_normalized, confidence, consideration_memo, consideration_created_by_user_id, consideration_created_at)
        VALUES ('owner', 'box', ?, ?, 0.1, 0.2, 0.4, 0.6, 1, '', 'owner', '2026-01-01T00:00:00.000Z')`).run(`box-${index}`, index + 1);
    }
    const event = { locals: { currentUser: admin }, url: new URL("http://example.test/considerations?taskId=owner&page=2") } as Parameters<typeof loadConsiderations>[0];
    const result = await loadConsiderations(event);
    expect(result).toMatchObject({ taskId: "owner", total: 51, pageNumber: 2, pageCount: 2 });
    expect(result?.entries).toHaveLength(1);
    expect(result?.entries[0].taskId).toBe("owner");
    expect(listConsiderations(admin, { page: 1, taskId: null }, fixture.db).total).toBe(52);
    expect(listTaskConsiderationCounts(admin, fixture.db).get("owner")).toBe(51);
    updateBoxConsideration("other", "other", "box", other, { memo: null, baseFingerprint: retrieveBoxConsideration("other", "other", "box", other, fixture.db)?.fingerprint ?? "none" }, fixture.db);
    expect(listConsiderations(admin, { page: 1, taskId: "other" }, fixture.db)).toEqual({ total: 0, entries: [] });
    expect(listTaskConsiderationCounts(admin, fixture.db).has("other")).toBe(false);
  });

  it("rejects invalid page parameters and unauthorized task filters", async () => {
    for (const [query, status] of [["?page=0", 400], ["?page=abc", 400], ["?taskId=other", 403], ["?taskId=missing", 404]] as const) {
      const event = { locals: { currentUser: owner }, url: new URL(`http://example.test/considerations${query}`) } as Parameters<typeof loadConsiderations>[0];
      await expect(Promise.resolve().then(() => loadConsiderations(event))).rejects.toMatchObject({ status });
    }
  });
});

describe("consideration API", () => {
  it.each([
    [null, '{"memo":"test","baseFingerprint":"none"}', "owner", 401, "unauthenticated"],
    [other, '{"memo":"test","baseFingerprint":"none"}', "owner", 403, "forbidden"],
    [owner, '{"memo":"test","baseFingerprint":"none"}', "other", 404, "not_found"],
    [owner, '{', "owner", 400, "malformed_json"],
    [owner, '{"memo":"test","baseFingerprint":"none","createdByUserId":"admin"}', "owner", 400, "invalid_consideration"],
    [owner, JSON.stringify({ memo: "x".repeat(4001), baseFingerprint: "none" }), "owner", 400, "invalid_consideration"],
  ] as const)("returns an error envelope for invalid or unauthorized input (%s)", async (user, body, pageId, status, code) => {
    const response = await invoke(user, body, pageId);
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ error: { code, reason: expect.any(String) } });
    expect(retrieveBoxConsideration("owner", "owner", "box", owner, fixture.db)).toBeNull();
  });

  it("saves a memo, rejects a stale update, and clears the registration with a null memo", async () => {
    const response = await invoke(owner, JSON.stringify({ memo: "A\nB", baseFingerprint: "none" }));
    expect(response.status).toBe(200);
    const result = parseConsiderationResponse(await response.json(), "box");
    expect(result?.consideration?.memo).toBe("A\nB");
    expect((await invoke(owner, JSON.stringify({ memo: "Stale", baseFingerprint: "none" }))).status).toBe(409);
    const removed = await invoke(owner, JSON.stringify({ memo: null, baseFingerprint: result?.consideration?.fingerprint }));
    expect(await removed.json()).toEqual({ consideration: null });
  });
});

async function invoke(user: CurrentUser | null, body: string, pageId = "owner"): Promise<Response> {
  return PUT({ request: new Request("http://example.test/api/tasks/owner/pages/owner/boxes/box/consideration", { method: "PUT", headers: { "content-type": "application/json" }, body }),
    locals: { currentUser: user, messages: messagesByLocale.ja }, params: { taskId: "owner", taskPageId: pageId, boxId: "box" } } as Parameters<typeof PUT>[0]);
}
