import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isHttpError } from "@sveltejs/kit";
import { listActivityLogActors, listActivityLogEventCodes, listActivityLogs, recordActivityLog } from "../src/lib/server/repositories/activity-logs";
import type { CurrentUser } from "../src/lib/types/domain";
import { createMigratedTestDatabase, type MigratedTestDatabase } from "./helpers/test-database";

const admin: CurrentUser = { id: "admin", loginId: "admin", displayName: "Admin", role: "admin", locale: "ja" };
const annotator: CurrentUser = { id: "annotator", loginId: "annotator", displayName: "Annotator", role: "annotator", locale: "ja" };
let fixture: MigratedTestDatabase;

beforeEach(() => {
  fixture = createMigratedTestDatabase("hanshiru-activity-logs-", 6);
  const now = "2026-08-03T00:00:00.000Z";
  for (const user of [admin, annotator]) {
    fixture.db.query("INSERT INTO users (id, login_id, display_name, role, locale, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, 'ja', 'hash', ?, ?)").run(user.id, user.loginId, user.displayName, user.role, now, now);
  }
});

afterEach(() => fixture.cleanup());

describe("activity log repository", () => {
  it("records server fields and lists them only for admins", () => {
    recordActivityLog(annotator, { eventCode: "page.navigated", httpMethod: null, routeId: null, path: "/tasks", sourcePath: "/" }, fixture.db);
    expect(listActivityLogs({ actorUserId: null, eventCodes: [], fromInclusive: null, toExclusive: null, page: 1 }, admin, fixture.db).records[0]).toMatchObject({
      actorUserId: annotator.id,
      eventCode: "page.navigated",
      path: "/tasks",
      sourcePath: "/"
    });
    expect(listActivityLogEventCodes(admin, fixture.db)).toEqual(["page.navigated"]);
    expect(listActivityLogActors(admin, fixture.db)).toEqual([{ id: annotator.id, loginId: annotator.loginId, displayName: annotator.displayName }]);
    let caught: unknown;
    try {
      listActivityLogs({ actorUserId: null, eventCodes: [], fromInclusive: null, toExclusive: null, page: 1 }, annotator, fixture.db);
    } catch (error) {
      caught = error;
    }
    expect(isHttpError(caught, 403)).toBe(true);
  });

  it("filters inclusive start and exclusive end minutes", () => {
    insertFixed("one", "annotation.saved", "2026-08-03T12:33:59.999Z");
    insertFixed("two", "annotation.saved", "2026-08-03T12:34:00.000Z");
    insertFixed("three", "page.navigated", "2026-08-03T12:34:59.999Z");
    insertFixed("four", "annotation.saved", "2026-08-03T12:35:00.000Z");
    const result = listActivityLogs({
      actorUserId: annotator.id,
      eventCodes: ["annotation.saved"],
      fromInclusive: "2026-08-03T12:34:00.000Z",
      toExclusive: "2026-08-03T12:35:00.000Z",
      page: 1
    }, admin, fixture.db);
    expect(result.records.map((record) => record.id)).toEqual(["two"]);
    expect(listActivityLogs({ actorUserId: null, eventCodes: [], fromInclusive: "2026-08-03T13:00:00.000Z", toExclusive: "2026-08-03T12:00:00.000Z", page: 1 }, admin, fixture.db).totalCount).toBe(0);
    expect(listActivityLogs({ actorUserId: admin.id, eventCodes: [], fromInclusive: null, toExclusive: null, page: 1 }, admin, fixture.db).totalCount).toBe(0);
  });

  it("matches any of the selected event codes", () => {
    insertFixed("one", "annotation.saved", "2026-08-03T12:33:00.000Z");
    insertFixed("two", "page.navigated", "2026-08-03T12:34:00.000Z");
    insertFixed("three", "session.login", "2026-08-03T12:35:00.000Z");
    const result = listActivityLogs({
      actorUserId: null,
      eventCodes: ["annotation.saved", "page.navigated"],
      fromInclusive: null,
      toExclusive: null,
      page: 1
    }, admin, fixture.db);
    expect(result.records.map((record) => record.id)).toEqual(["two", "one"]);
  });

  it("paginates 50 rows, clamps pages, and orders equal timestamps by id descending", () => {
    for (let index = 0; index < 52; index += 1) insertFixed(String(index).padStart(3, "0"), "page.navigated", "2026-08-03T12:34:00.000Z");
    const first = listActivityLogs({ actorUserId: null, eventCodes: [], fromInclusive: null, toExclusive: null, page: -1 }, admin, fixture.db);
    const last = listActivityLogs({ actorUserId: null, eventCodes: [], fromInclusive: null, toExclusive: null, page: 99 }, admin, fixture.db);
    expect(first).toMatchObject({ totalCount: 52, page: 1, pageCount: 2 });
    expect(first.records).toHaveLength(50);
    expect(first.records[0].id).toBe("051");
    expect(last.page).toBe(2);
    expect(last.records.map((record) => record.id)).toEqual(["001", "000"]);
  });

  it("returns page one for an empty result and rejects unsafe paths", () => {
    expect(listActivityLogs({ actorUserId: null, eventCodes: [], fromInclusive: null, toExclusive: null, page: 5 }, admin, fixture.db)).toMatchObject({ totalCount: 0, page: 1, pageCount: 1, records: [] });
    expect(() => recordActivityLog(admin, { eventCode: "page.navigated", httpMethod: null, routeId: null, path: "https://example.test/tasks", sourcePath: null }, fixture.db)).toThrow();
    expect(() => recordActivityLog(admin, { eventCode: "page.navigated", httpMethod: null, routeId: null, path: "/tasks?secret=value", sourcePath: null }, fixture.db)).toThrow();
  });
});

function insertFixed(id: string, eventCode: string, createdAt: string): void {
  fixture.db.query("INSERT INTO user_activity_logs (id, actor_user_id, event_code, http_method, route_id, path, source_path, created_at) VALUES (?, ?, ?, NULL, NULL, '/tasks', NULL, ?)").run(id, annotator.id, eventCode, createdAt);
}
