import { describe, expect, it } from "vitest";
import {
  annotationBoxPixelRect,
  boxFillColor,
  buildAnnotationEdgeRenderAttrs,
  buildAnnotationRenderBoxes,
  colorWithAlpha,
  sortAnnotationBoxesForRender,
} from "../src/lib/annotation/rendering";
import type { AnnotationBox, AnnotationCategory } from "../src/lib/types/domain";

describe("annotation rendering", () => {
  it("keeps edge strokes, arrowheads, and click targets readable at every zoom level", () => {
    for (const scale of [0.1, 0.18, 0.5, 1, 4]) {
      for (const selected of [false, true]) {
        const attrs = buildAnnotationEdgeRenderAttrs(scale, selected);
        expect(attrs.strokeWidth * scale).toBeCloseTo(selected ? 4 : 3);
        expect(attrs.pointerLength * scale).toBeCloseTo(16);
        expect(attrs.pointerWidth * scale).toBeCloseTo(14);
        expect(attrs.hitStrokeWidth * scale).toBeCloseTo(16);
      }
    }
  });

  it("converts hex colors to rgba with the requested alpha", () => {
    expect(colorWithAlpha("#0f766e", 0.08)).toBe("rgba(15, 118, 110, 0.08)");
    expect(colorWithAlpha("#abc", 0.18)).toBe("rgba(170, 187, 204, 0.18)");
  });

  it("uses the fallback fill color when a box has no known category", () => {
    expect(boxFillColor(undefined)).toBe("rgba(17, 119, 51, 0.08)");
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

  it("uses the current category color for both border and fill when its stored background differs", () => {
    const category: Pick<AnnotationCategory, "id" | "colorMain" | "colorBackground"> = {
      id: "text", colorMain: "#0f766e", colorBackground: "#7c3aed",
    };
    const [renderBox] = buildAnnotationRenderBoxes({
      boxes: [buildTestBox({ categoryIds: ["text"] })],
      categories: [category],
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

  it("applies the requested border width and fill opacity without changing box geometry", () => {
    const box = buildTestBox({ categoryIds: ["text"] });
    const [renderBox] = buildAnnotationRenderBoxes({
      boxes: [box], categories: [{ id: "text", colorMain: "#0f766e" }],
      imageSize: { width: 100, height: 100 }, strokeWidth: 6, fillOpacity: 0.5,
    });
    expect(renderBox.attrs).toMatchObject({ strokeWidth: 6, fill: "rgba(15, 118, 110, 0.5)", opacity: 1 });
    expect(renderBox.box).toEqual(box);
  });

  it("dims only unrelated boxes while a graph selection is active", () => {
    const input = {
      boxes: ["selected", "source", "member", "other"].map((boxId) => buildTestBox({ boxId })),
      categories: [],
      imageSize: { width: 100, height: 100 },
      selectedGroupMemberBoxIds: ["member"],
      sourceBoxId: "source",
      dimUnselected: true,
    };
    const focused = buildAnnotationRenderBoxes({ ...input, selectedBoxIds: ["selected"] });
    const others = focused.filter(({ box }) => box.boxId !== "other");
    expect(others.every(({ attrs }) => attrs.opacity === 1)).toBe(true);
    expect(focused.find(({ box }) => box.boxId === "other")?.attrs.opacity).toBeLessThan(1);
    expect(buildAnnotationRenderBoxes(input).every(({ attrs }) => attrs.opacity === 1)).toBe(true);
  });

  it.each(["selected", "source"])("keeps the border visible when a %s box has a transparent background", (state) => {
    const box = buildTestBox({ categoryIds: ["text"] });
    const [renderBox] = buildAnnotationRenderBoxes({
      boxes: [box], categories: [{ id: "text", colorMain: "#0f766e" }],
      imageSize: { width: 100, height: 100 }, strokeWidth: 0.5, fillOpacity: 0,
      selectedBoxIds: state === "selected" ? [box.boxId] : [],
      sourceBoxId: state === "source" ? box.boxId : null,
    });
    expect(renderBox.attrs.strokeWidth).toBe(state === "source" ? 3.5 : 1.5);
    expect(renderBox.attrs.fill).toBe(state === "source" ? "rgba(220, 38, 38, 0)" : "rgba(15, 118, 110, 0)");
    expect(renderBox.attrs.opacity).toBe(1);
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
