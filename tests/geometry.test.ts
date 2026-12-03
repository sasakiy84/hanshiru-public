import { describe, expect, it } from "vitest";
import { areAnnotationBoxesEquivalent, moveSelectedBoxesWithinImage, normalizeXyxy, retrieveBoxesIntersectingRange, scaledImageRectToNormalizedBox } from "../src/lib/annotation/geometry";
import type { AnnotationBox } from "../src/lib/types/domain";

const box: AnnotationBox = { boxId: "b1", xyxyNormalized: [0.1, 0.1, 0.3, 0.3], categoryIds: ["cat-a"], confidence: 1, text: null };

describe("annotation geometry", () => {
  it("orders and clamps normalized xyxy values", () => {
    expect(normalizeXyxy([1.2, 0.8, -0.2, 0.1])).toEqual([0, 0.1, 1, 0.8]);
  });

  it("selects boxes that intersect the selection range", () => {
    expect(retrieveBoxesIntersectingRange([box], { x1: 0.3, y1: 0.3, x2: 0.5, y2: 0.5 })).toEqual(["b1"]);
  });

  it("treats category order and box order as equivalent after save normalization", () => {
    const left: AnnotationBox[] = [{ ...box, categoryIds: ["cat-b", "cat-a"] }];
    const right: AnnotationBox[] = [{ ...box, categoryIds: ["cat-a", "cat-b"] }];
    expect(areAnnotationBoxesEquivalent(left, right)).toBe(true);
  });

  it("treats property insertion order as equivalent after save normalization", () => {
    const left: AnnotationBox[] = [{ boxId: "b1", xyxyNormalized: [0.1, 0.1, 0.3, 0.3], categoryIds: [], confidence: 1, text: null }];
    const right: AnnotationBox[] = [{ boxId: "b1", xyxyNormalized: [0.1, 0.1, 0.3, 0.3], confidence: 1, text: null, categoryIds: [] }];
    expect(areAnnotationBoxesEquivalent(left, right)).toBe(true);
  });

  it("bakes non-uniform transformer scale into normalized rectangle geometry", () => {
    expect(scaledImageRectToNormalizedBox(
      { x: 100, y: 200, width: 200, height: 100, scaleX: 1.5, scaleY: 2 },
      { width: 1000, height: 1000 }
    )).toEqual([0.1, 0.2, 0.4, 0.4]);
  });

  it("orders and clamps transformed rectangle geometry", () => {
    expect(scaledImageRectToNormalizedBox(
      { x: 900, y: 900, width: 200, height: 200, scaleX: -1, scaleY: 2 },
      { width: 1000, height: 1000 }
    )).toEqual([0.7, 0.9, 0.9, 1]);
  });
});

describe("moving selected boxes", () => {
  it("moves only selected boxes without mutating the editor state", () => {
    const source: AnnotationBox[] = [box, { ...box, boxId: "other" }];
    const moved = moveSelectedBoxesWithinImage(source, [box.boxId], { x: 0.1, y: 0.2 });
    expect(moved[0].xyxyNormalized[0]).toBeCloseTo(0.2);
    expect(moved[0].xyxyNormalized[1]).toBeCloseTo(0.3);
    expect(moved[0].xyxyNormalized[2]).toBeCloseTo(0.4);
    expect(moved[0].xyxyNormalized[3]).toBeCloseTo(0.5);
    expect(moved[1]).toBe(source[1]);
    expect(source[0].xyxyNormalized).toEqual([0.1, 0.1, 0.3, 0.3]);
  });

  it.each([{ x: -2, y: -2, origin: 0 }, { x: 2, y: 2, origin: 0.8 }])("clamps movement to the image while preserving width and height: %j", ({ x, y, origin }) => {
    const [moved] = moveSelectedBoxesWithinImage([box], [box.boxId], { x, y });
    expect(moved.xyxyNormalized[0]).toBeCloseTo(origin);
    expect(moved.xyxyNormalized[1]).toBeCloseTo(origin);
    expect(moved.xyxyNormalized[2] - moved.xyxyNormalized[0]).toBeCloseTo(0.2);
    expect(moved.xyxyNormalized[3] - moved.xyxyNormalized[1]).toBeCloseTo(0.2);
  });

  it("returns the same array when selection is absent or movement is blocked", () => {
    const source: AnnotationBox[] = [{ ...box, xyxyNormalized: [0, 0, 0.25, 0.25] }];
    expect(moveSelectedBoxesWithinImage(source, [], { x: 0.1, y: 0.1 })).toBe(source);
    expect(moveSelectedBoxesWithinImage(source, [box.boxId], { x: -0.1, y: -0.1 })).toBe(source);
    expect(moveSelectedBoxesWithinImage(source, [box.boxId], { x: 0, y: 0 })).toBe(source);
  });
});
