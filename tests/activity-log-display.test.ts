import { describe, expect, it } from "vitest";
import { decodeActivityPath } from "../src/lib/activity-log-display";

describe("activity log path display", () => {
  it("decodes URL-encoded document names without decoding path delimiters", () => {
    expect(decodeActivityPath("/documents/%E6%96%87%E6%9B%B81/page%2F1"))
      .toBe("/documents/文書1/page%2F1");
  });

  it("keeps the stored path when percent encoding is malformed", () => {
    expect(decodeActivityPath("/documents/%E4%B8")).toBe("/documents/%E4%B8");
  });
});
