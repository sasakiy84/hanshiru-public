import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Cookies } from "@sveltejs/kit";
import { handle } from "../src/hooks.server";
import { hashSessionToken } from "../src/lib/server/auth";
import type { CurrentUser } from "../src/lib/types/domain";
import { createMigratedTestDatabase, type MigratedTestDatabase } from "./helpers/test-database";

const annotator: CurrentUser = { id: "annotator", loginId: "annotator", displayName: "Annotator", role: "annotator", locale: "ja" };
const admin: CurrentUser = { id: "admin", loginId: "admin", displayName: "Admin", role: "admin", locale: "ja" };
let fixture: MigratedTestDatabase;
const tokens = new Map<string, string>();

beforeEach(() => {
  fixture = createMigratedTestDatabase("hanshiru-activity-hook-");
  const now = new Date().toISOString();
  for (const user of [annotator, admin]) {
    fixture.db.query("INSERT INTO users (id, login_id, display_name, role, locale, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, 'ja', 'hash', ?, ?)").run(user.id, user.loginId, user.displayName, user.role, now, now);
    const token = crypto.randomUUID();
    tokens.set(user.id, token);
    fixture.db.query("INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)").run(`session-${user.id}`, user.id, hashSessionToken(token), "2099-01-01T00:00:00.000Z", now);
  }
  fixture.db.query("INSERT INTO documents (id, folder_name, title, thumbnail_file_name, page_count) VALUES ('document', 'document', 'Document', '001.png', 1)").run();
  fixture.db.query("INSERT INTO document_pages (id, document_id, file_name, page_order) VALUES ('document-page', 'document', '001.png', 1)").run();
  fixture.db.query("INSERT INTO annotation_tasks (id, document_id, assignee_user_id, workflow_status, created_at, updated_at) VALUES ('task', 'document', ?, 'in_progress', ?, ?)").run(annotator.id, now, now);
  fixture.db.query("INSERT INTO annotation_task_pages (id, task_id, document_page_id, task_page_order, created_at) VALUES ('page', 'task', 'document-page', 1, ?)").run(now);
});

afterEach(() => {
  tokens.clear();
  fixture.cleanup();
});

describe("activity logging hook", () => {
  it("records only successful allowlisted mutations with the required role", async () => {
    expect((await invoke({ user: annotator, routeId: "/api/tasks/[taskId]/pages/[taskPageId]/annotations", path: "/api/tasks/task/pages/page/annotations", status: 200 })).status).toBe(200);
    await invoke({ user: annotator, routeId: "/api/tasks/[taskId]/pages/[taskPageId]/annotations", path: "/api/tasks/task/pages/page/annotations?cache=1", status: 200 });
    await invoke({ user: annotator, routeId: "/api/tasks/[taskId]/pages/[taskPageId]/annotations", path: "/api/tasks/task/pages/page/annotations", status: 409 });
    await invoke({ user: annotator, routeId: "/api/tasks/[taskId]/pages/[taskPageId]/vlm/graph-type-candidates", path: "/api/tasks/task/pages/page/vlm/graph-type-candidates", status: 200 });
    await invoke({ user: annotator, routeId: "/admin/users", path: "/admin/users?/update", status: 303 });
    await invoke({ user: admin, routeId: "/admin/users", path: "/admin/users?/update", status: 200 });

    expect(fixture.db.query<{ event_code: string; actor_user_id: string; path: string }, []>("SELECT event_code, actor_user_id, path FROM user_activity_logs ORDER BY created_at, id").all()).toEqual(expect.arrayContaining([
      { event_code: "annotation.saved", actor_user_id: annotator.id, path: "/api/tasks/task/pages/page/annotations" },
      { event_code: "admin.user.updated", actor_user_id: admin.id, path: "/admin/users" }
    ]));
    expect(fixture.db.query<{ count: number }, []>("SELECT COUNT(*) AS count FROM user_activity_logs").get()?.count).toBe(2);
  });

  it("keeps the successful response when activity insertion fails", async () => {
    fixture.db.run("DROP TABLE user_activity_logs");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const response = await invoke({ user: annotator, routeId: "/tasks", path: "/tasks?/submit", status: 303 });
      expect(response.status).toBe(303);
      expect(consoleError).toHaveBeenCalledWith("Failed to record a successful user activity event.");
    } finally {
      consoleError.mockRestore();
    }
  });
});

async function invoke(input: { user: CurrentUser; routeId: string; path: string; status: number }): Promise<Response> {
  const url = new URL(input.path, "http://example.test");
  return await handle({
    event: {
      request: new Request(url, { method: "POST", headers: { origin: url.origin } }),
      url,
      route: { id: input.routeId },
      params: input.routeId.includes("[taskId]") ? { taskId: "task", taskPageId: "page" } : {},
      locals: {} as App.Locals,
      cookies: createCookies(tokens.get(input.user.id)!)
    },
    resolve: async () => new Response(null, { status: input.status })
  } as unknown as Parameters<typeof handle>[0]);
}

function createCookies(token: string): Cookies {
  return {
    get: (name: string) => name === "hanshiru_session" ? token : undefined,
    getAll: () => [],
    set: () => undefined,
    delete: () => undefined,
    serialize: () => ""
  } as Cookies;
}
