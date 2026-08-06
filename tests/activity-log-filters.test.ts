import { describe, expect, it } from "vitest";
import { parseActivityLogActorUserId, parseActivityLogDateTime, parseActivityLogEventCode, parseActivityLogEventCodes, parseActivityLogPage, toActivityLogExclusiveMinute } from "../src/lib/server/activity-log-filters";

describe("activity log filters", () => {
  it("parses real UTC minutes and makes the end minute exclusive", () => {
    expect(parseActivityLogDateTime("2026-08-03T12:34")).toBe("2026-08-03T12:34:00.000Z");
    expect(toActivityLogExclusiveMinute("2026-08-03T12:34")).toBe("2026-08-03T12:35:00.000Z");
  });

  it.each([null, "", "2026-02-30T12:00", "2026-08-03 12:00", "2026-08-03T24:00", "2026-08-03T12:60"])("rejects invalid datetime %s", (value) => {
    expect(parseActivityLogDateTime(value)).toBeNull();
  });

  it("validates event codes and page numbers", () => {
    expect(parseActivityLogEventCode("annotation.saved")).toBe("annotation.saved");
    expect(parseActivityLogEventCode("bad event")).toBeNull();
    expect(parseActivityLogEventCodes(["annotation.saved", "bad event", "page.navigated", "annotation.saved"]))
      .toEqual(["annotation.saved", "page.navigated"]);
    expect(parseActivityLogPage("3")).toBe(3);
    expect(parseActivityLogPage("0")).toBe(1);
    expect(parseActivityLogPage("-2")).toBe(1);
    expect(parseActivityLogPage("not-a-number")).toBe(1);
  });

  it("accepts bounded user ids and rejects empty or unsafe values", () => {
    expect(parseActivityLogActorUserId("user-1")).toBe("user-1");
    expect(parseActivityLogActorUserId("")).toBeNull();
    expect(parseActivityLogActorUserId("user\n1")).toBeNull();
    expect(parseActivityLogActorUserId("x".repeat(256))).toBeNull();
  });
});
