// Verifies request-wide mutation protection before route actions or API handlers run.
import { isHttpError } from "@sveltejs/kit";
import { describe, expect, it } from "vitest";
import { assertSameOriginMutation } from "../src/hooks.server";

describe("server hook mutation protection", () => {
  it("rejects mutation requests when neither Origin nor Referer proves same origin", () => {
    let caught: unknown;

    try {
      assertSameOriginMutation(new Request("http://example.test/tasks", { method: "POST" }));
    } catch (error) {
      caught = error;
    }

    expect(isHttpError(caught, 403)).toBe(true);
  });


  it("allows mutation requests with a same-origin Origin or Referer", () => {
    expect(() => {
      assertSameOriginMutation(new Request("http://example.test/tasks", { method: "POST", headers: { origin: "http://example.test" } }));
    }).not.toThrow();
    expect(() => {
      assertSameOriginMutation(new Request("http://example.test/tasks", { method: "POST", headers: { referer: "http://example.test/tasks" } }));
    }).not.toThrow();
  });

  it("rejects mutation requests with a cross-origin Origin header", () => {
    let caught: unknown;

    try {
      assertSameOriginMutation(new Request("http://example.test/tasks", { method: "POST", headers: { origin: "http://attacker.test" } }));
    } catch (error) {
      caught = error;
    }

    expect(isHttpError(caught, 403)).toBe(true);
  });

  it("rejects a malformed Referer as a 403 instead of exposing a URL parse error", () => {
    let caught: unknown;
    try {
      assertSameOriginMutation(new Request("http://example.test/tasks", { method: "POST", headers: { referer: "not a URL" } }));
    } catch (error) {
      caught = error;
    }
    expect(isHttpError(caught, 403)).toBe(true);
  });
});
