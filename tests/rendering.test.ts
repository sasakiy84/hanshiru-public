import { describe, expect, it } from "vitest";
import {
  annotationBoxPixelRect,
  boxFillColor,
  buildAnnotationRenderBoxes,
  colorWithAlpha,
  sortAnnotationBoxesForRender,
} from "../src/lib/annotation/rendering";
import type { AnnotationBox } from "../src/lib/types/domain";

describe("annotation rendering", () => {
  it("converts hex colors to rgba with the requested alpha", () => {
    expect(colorWithAlpha("#0f766e", 0.08)).toBe("rgba(15, 118, 110, 0.08)");
    expect(colorWithAlpha("#abc", 0.18)).toBe("rgba(170, 187, 204, 0.18)");
  });

  it("uses the fallback fill color when a box has no known category", () => {
    expect(boxFillColor(undefined, false)).toBe("rgba(17, 119, 51, 0.08)");
  });

  it("converts normalized coordinates to image pixel coordinates", () => {
    const rect = annotationBoxPixelRect(
      buildTestBox({ xyxyNormalized: [0.1, 0.2, 0.4, 0.6] }),
      { width: 1000, height: 500 },
    );
    expect(rect.x).toBeCloseTo(100);
    expect(rect.y).toBeCloseTo(100);
    expect(rect.width).toBeCloseTo(300);
    expect(rect.height).toBeCloseTo(200);
  });

  it("draws larger boxes before smaller boxes", () => {
    const small = buildTestBox({ boxId: "small", xyxyNormalized: [0, 0, 0.1, 0.1] });
    const large = buildTestBox({ boxId: "large", xyxyNormalized: [0, 0, 0.5, 0.5] });

    expect(sortAnnotationBoxesForRender([small, large]).map((box: AnnotationBox): string => box.boxId)).toEqual(["large", "small"]);
  });

  it("builds the same default style as AnnotationCanvas for an unselected box", () => {
    const [renderBox] = buildAnnotationRenderBoxes({
      boxes: [buildTestBox({ categoryIds: ["text"] })],
      categories: [{ id: "text", colorMain: "#0f766e", colorBackground: "#0f766e" }],
      imageSize: { width: 100, height: 100 },
    });

    expect(renderBox.attrs).toMatchObject({
      stroke: "#0f766e",
      strokeWidth: 2,
      fill: "rgba(15, 118, 110, 0.08)",
      opacity: 1,
      dash: [],
      draggable: false,
    });
  });

  it("does not create label-specific attrs when labels are hidden in the CLI", () => {
    const [renderBox] = buildAnnotationRenderBoxes({
      boxes: [buildTestBox({ categoryIds: ["text"] })],
      categories: [{ id: "text", colorMain: "#0f766e", colorBackground: "#0f766e" }],
      imageSize: { width: 100, height: 100 },
    });

    expect(Object.keys(renderBox.attrs)).not.toContain("label");
  });
});

function buildTestBox(input: Partial<AnnotationBox>): AnnotationBox {
  return {
    boxId: "box-1",
    xyxyNormalized: [0, 0, 0.2, 0.2],
    categoryIds: [],
    confidence: 1,
    text: null,
    ...input,
  };
}
