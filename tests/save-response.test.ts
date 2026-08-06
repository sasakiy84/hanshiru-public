import { describe, expect, it } from "vitest";
import { parseAnnotationSaveResponse, parseAnnotationTargetPageResponse } from "../src/lib/annotation/save-response";

describe("annotation response parsers", () => {
  it("accepts an exact save response and rejects malformed fields", () => {
    const valid = { unchanged: false, stateVersion: 2, scopeFingerprint: "a".repeat(64), savedAt: "2026-08-02T00:00:00.000Z" };
    expect(parseAnnotationSaveResponse(valid)).toEqual(valid);
    expect(parseAnnotationSaveResponse({ ...valid, stateVersion: 1.5 })).toBeNull();
    expect(parseAnnotationSaveResponse({ ...valid, unexpected: true })).toBeNull();
  });

  it("validates nested target node payloads", () => {
    const valid = { stateVersion: 3, taskPage: { id: "page", fileName: "1.jpg", taskPageOrder: 1 }, document: { imageUrl: "/1.jpg", imageWidth: 100, imageHeight: 200, boxes: [{ boxId: "box", xyxyNormalized: [0, 0, 1, 1], categoryIds: [], confidence: 1, text: null }], groups: [] } };
    expect(parseAnnotationTargetPageResponse(valid)).toEqual(valid);
    expect(parseAnnotationTargetPageResponse({ ...valid, document: { ...valid.document, boxes: [{ boxId: "box" }] } })).toBeNull();
  });
});
