import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { POST } from "../src/routes/api/activity/navigation/+server";
import type { CurrentUser } from "../src/lib/types/domain";
import { createMigratedTestDatabase, type MigratedTestDatabase } from "./helpers/test-database";

const user: CurrentUser = { id: "user", loginId: "user", displayName: "User", role: "annotator", locale: "ja" };
let fixture: MigratedTestDatabase;

beforeEach(() => {
  fixture = createMigratedTestDatabase("hanshiru-activity-navigation-", 6);
  const now = new Date().toISOString();
  fixture.db.query("INSERT INTO users (id, login_id, display_name, role, locale, password_hash, created_at, updated_at) VALUES (?, ?, ?, 'annotator', 'ja', 'hash', ?, ?)").run(user.id, user.loginId, user.displayName, now, now);
});

afterEach(() => fixture.cleanup());

describe("activity navigation API", () => {
  it("derives the destination from the same-origin Referer and records it", async () => {
    const response = await invoke(JSON.stringify({ fromPath: "/" }), user, "http://example.test/tasks?ignored=1");
    expect(response.status).toBe(204);
    expect(fixture.db.query<{ path: string; source_path: string }, []>("SELECT path, source_path FROM user_activity_logs").get()).toEqual({ path: "/tasks", source_path: "/" });
  });

  it("requires authentication before parsing the body", async () => {
    const response = await invoke("{", null, "http://example.test/tasks");
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "unauthenticated" } });
  });

  it.each([
    ["malformed JSON", "{", "http://example.test/tasks"],
    ["absolute source", JSON.stringify({ fromPath: "https://example.test/" }), "http://example.test/tasks"],
    ["query source", JSON.stringify({ fromPath: "/?secret=value" }), "http://example.test/tasks"],
    ["extra field", JSON.stringify({ fromPath: "/", eventCode: "forged" }), "http://example.test/tasks"],
    ["cross-origin referer", JSON.stringify({ fromPath: "/" }), "http://attacker.test/tasks"],
    ["malformed referer", JSON.stringify({ fromPath: "/" }), "not a URL"]
  ])("rejects %s", async (_label, body, referer) => {
    const response = await invoke(body, user, referer);
    expect(response.status).toBe(400);
    expect(fixture.db.query<{ count: number }, []>("SELECT COUNT(*) AS count FROM user_activity_logs").get()?.count).toBe(0);
  });

  it("does not record same-path or activity-log navigation", async () => {
    expect((await invoke(JSON.stringify({ fromPath: "/tasks" }), user, "http://example.test/tasks?filter=1")).status).toBe(204);
    expect((await invoke(JSON.stringify({ fromPath: "/tasks" }), user, "http://example.test/admin/activity-logs")).status).toBe(204);
    expect(fixture.db.query<{ count: number }, []>("SELECT COUNT(*) AS count FROM user_activity_logs").get()?.count).toBe(0);
  });
});

async function invoke(body: string, currentUser: CurrentUser | null, referer: string): Promise<Response> {
  return await POST({
    request: new Request("http://example.test/api/activity/navigation", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://example.test", referer },
      body
    }),
    locals: { currentUser, locale: "ja", messages: messagesByLocale.ja }
  } as Parameters<typeof POST>[0]) as Response;
}
