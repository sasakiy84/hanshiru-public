import { describe, expect, it } from "vitest";
import { formatTimestampToMinute } from "../src/lib/date-time";

describe("timestamp display", () => {
  it("formats ISO timestamps through minutes without changing their displayed clock time", () => {
    expect(formatTimestampToMinute("2026-08-03T07:12:59.123Z")).toBe("2026-08-03 07:12");
    expect(formatTimestampToMinute("2026-08-03T16:12:59+09:00")).toBe("2026-08-03 16:12");
  });

  it("keeps minute-precision datetime-local values at minute precision", () => {
    expect(formatTimestampToMinute("2026-08-03T07:12")).toBe("2026-08-03 07:12");
  });

  it("uses the empty-state marker for missing timestamps", () => {
    expect(formatTimestampToMinute(null)).toBe("-");
    expect(formatTimestampToMinute("")).toBe("-");
  });

  it("preserves unexpected non-empty values instead of hiding source data", () => {
    expect(formatTimestampToMinute("unknown timestamp")).toBe("unknown timestamp");
  });
});
