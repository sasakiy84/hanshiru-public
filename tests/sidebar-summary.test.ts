import { describe, expect, it } from "vitest";
import {
  buildCategoryCountSummary,
  buildGraphTypeCountSummary,
  filterAndSortAnnotationBoxes,
  type BoxSortOrder,
} from "../src/lib/annotation/sidebar-summary";
import type {
  AnnotationBox,
  AnnotationCategory,
} from "../src/lib/types/domain";

function makeBox(
  boxId: string,
  overrides: Partial<AnnotationBox> = {},
): AnnotationBox {
  return {
    boxId,
    categoryIds: [],
    xyxyNormalized: [0.1, 0.1, 0.2, 0.2],
    confidence: 1,
    text: null,
    ...overrides,
  };
}
const categories: AnnotationCategory[] = [
  {
    id: "a",
    name: "Alpha",
    colorMain: "#123456",
    colorBackground: "#ffffff",
    colorText: "#000000",
    descriptionMarkdown: "",
    sortOrder: 0,
    isSelectable: true,
  },
];
const labels = { uncategorized: "Uncategorized", complex: "Complex" };

describe("sidebar summaries", () => {
  it("counts unclassified, multiple, known and unknown categories and sorts by count then name", () => {
    const boxes = [
      makeBox("1", { categoryIds: ["a"] }),
      makeBox("2", { categoryIds: ["a"] }),
      makeBox("3"),
      makeBox("4", { categoryIds: ["a", "b"] }),
      makeBox("5", { categoryIds: ["missing"] }),
    ];
    const unusedCategory = { ...categories[0], id: "unused", name: "Aardvark" };
    expect(
      buildCategoryCountSummary(boxes, [...categories, unusedCategory], labels),
    ).toEqual([
      { key: "a", name: "Alpha", color: "#123456", count: 3 },
      { key: "b", name: "b", color: "#64748b", count: 1 },
      { key: "missing", name: "missing", color: "#64748b", count: 1 },
      {
        key: "__uncategorized__",
        name: "Uncategorized",
        color: "#64748b",
        count: 1,
      },
      { key: "unused", name: "Aardvark", color: "#123456", count: 0 },
    ]);
  });

  it("counts each graph type and omits unused or unknown type definitions", () => {
    expect(
      buildGraphTypeCountSummary(
        [["a", "b"], ["b"], ["missing"], []],
        [
          { id: "a", name: "Alpha", colorMain: "#111111" },
          { id: "b", name: "Beta", colorMain: "#222222" },
          { id: "unused", name: "Unused", colorMain: "#333333" },
        ],
      ),
    ).toEqual([
      { key: "b", name: "Beta", color: "#222222", count: 2 },
      { key: "a", name: "Alpha", color: "#111111", count: 1 },
    ]);
  });

  it("orders equal graph counts by display name rather than definition order", () => {
    expect(
      buildGraphTypeCountSummary(
        [["b", "a"]],
        [
          { id: "b", name: "Beta", colorMain: "#222222" },
          { id: "a", name: "Alpha", colorMain: "#111111" },
        ],
      ).map((item) => item.key),
    ).toEqual(["a", "b"]);
  });

  it("keeps selectable categories and the uncategorized toggle when no boxes exist", () => {
    const styleOnlyCategory = {
      ...categories[0],
      id: "style",
      isSelectable: false,
    };
    expect(
      buildCategoryCountSummary([], [...categories, styleOnlyCategory], labels),
    ).toEqual([
      { key: "a", name: "Alpha", color: "#123456", count: 0 },
      {
        key: "__uncategorized__",
        name: "Uncategorized",
        color: "#64748b",
        count: 0,
      },
    ]);
    expect(buildGraphTypeCountSummary([], [])).toEqual([]);
  });
});

const boxes: AnnotationBox[] = [
  makeBox("lower", { xyxyNormalized: [0, 0.4, 0.2, 0.9] }),
  makeBox("right", {
    xyxyNormalized: [0.6, 0.1, 0.7, 0.2],
    categoryIds: ["a", "b"],
  }),
  makeBox("left", { xyxyNormalized: [0.1, 0.1, 0.4, 0.4], categoryIds: ["a"] }),
];

describe("sidebar box list", () => {
  it.each<[readonly string[] | null, string[]]>([
    [null, ["lower", "right", "left"]],
    [[], []],
    [["__uncategorized__"], ["lower"]],
    [
      ["b", "__uncategorized__"],
      ["lower", "right"],
    ],
    [
      ["a", "b"],
      ["right", "left"],
    ],
    [["missing"], []],
  ])("filters %s without changing document order", (filter, expected) => {
    expect(
      filterAndSortAnnotationBoxes(boxes, filter, "document").map(
        (box) => box.boxId,
      ),
    ).toEqual(expected);
  });

  it.each<[BoxSortOrder, string[]]>([
    ["document", ["lower", "right", "left"]],
    ["area_asc", ["right", "left", "lower"]],
    ["area_desc", ["lower", "left", "right"]],
    ["coordinate_asc", ["left", "right", "lower"]],
    ["coordinate_desc", ["lower", "right", "left"]],
  ])("orders boxes by %s", (order, expected) => {
    expect(
      filterAndSortAnnotationBoxes(boxes, null, order).map((box) => box.boxId),
    ).toEqual(expected);
  });

  it("sorts only the filtered list and leaves the editor's boxes untouched", () => {
    const before = structuredClone(boxes);
    expect(filterAndSortAnnotationBoxes(boxes, ["a"], "area_desc")).toEqual([
      boxes[2],
      boxes[1],
    ]);
    expect(boxes).toEqual(before);
  });
});
