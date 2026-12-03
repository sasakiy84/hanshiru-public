import { describe, expect, it } from "vitest";
import {
  boxCategorySelectionState,
  toggleBoxCategory,
} from "../src/lib/annotation/box-categories";
import type { AnnotationBox } from "../src/lib/types/domain";

function box(boxId: string, categoryIds: string[]): AnnotationBox {
  return {
    boxId,
    categoryIds,
    xyxyNormalized: [0, 0, 1, 1],
    confidence: 1,
    text: null,
  };
}

describe("box category selection", () => {
  it.each([
    [[], "none"],
    [[box("one", ["title"])], "all"],
    [[box("one", ["title"]), box("two", ["mark"])], "some"],
    [[box("one", [])], "none"],
  ] satisfies Array<[AnnotationBox[], "none" | "some" | "all"]>)(
    "reports the selection state for %j",
    (boxes, state) => {
      expect(boxCategorySelectionState(boxes, "title")).toBe(state);
    },
  );

  it("adds a mixed category to all target boxes while preserving their other categories", () => {
    const boxes = [
      box("one", ["title"]),
      box("two", ["mark"]),
      box("other", ["photo"]),
    ];
    const before = structuredClone(boxes);
    const updated = toggleBoxCategory(boxes, ["one", "two"], "mark");
    expect(updated.map((box) => box.categoryIds)).toEqual([
      ["title", "mark"],
      ["mark"],
      ["photo"],
    ]);
    expect(updated[2]).toBe(boxes[2]);
    expect(boxes).toEqual(before);
  });

  it("removes a category from all target boxes and allows the last category to be cleared", () => {
    const boxes = [
      box("one", ["title"]),
      box("two", ["title", "mark"]),
      box("other", ["title"]),
    ];
    expect(
      toggleBoxCategory(boxes, ["one", "two"], "title").map(
        (box) => box.categoryIds,
      ),
    ).toEqual([[], ["mark"], ["title"]]);
  });
});
