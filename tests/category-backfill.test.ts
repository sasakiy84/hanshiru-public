import { describe, expect, it } from "vitest";
import { calculateBoxIou, planUnclassifiedCategoryBackfill, type SavedCategorySourceBox } from "../src/lib/annotation/category-backfill";
import type { AnnotationBox } from "../src/lib/types/domain";

const currentBox: AnnotationBox = {
  boxId: "current-1",
  xyxyNormalized: [0, 0, 1, 1],
  categoryIds: [],
  confidence: 0.75,
  text: "kept"
};

function source(sourceBoxId: string, xyxyNormalized: [number, number, number, number], categoryIds: string[]): SavedCategorySourceBox {
  return { sourceBoxId, xyxyNormalized, categoryIds };
}

describe("category backfill", () => {
  it("uses a strict IoU threshold", () => {
    const atThreshold = source("at-threshold", [0, 0, 0.9, 1], ["cat-title"]);
    const aboveThreshold = source("above-threshold", [0, 0, 0.901, 1], ["cat-title"]);
    const threshold = calculateBoxIou(currentBox.xyxyNormalized, atThreshold.xyxyNormalized);

    expect(threshold).toBeCloseTo(0.9);
    expect(planUnclassifiedCategoryBackfill([currentBox], [atThreshold], threshold).unmatchedBoxIds).toEqual(["current-1"]);
    expect(planUnclassifiedCategoryBackfill([currentBox], [aboveThreshold], 0.9).assignments).toEqual([
      { boxId: "current-1", sourceBoxId: "above-threshold", iou: 0.901, categoryIds: ["cat-title"] }
    ]);
  });

  it("normalizes and assigns multiple source categories", () => {
    const plan = planUnclassifiedCategoryBackfill(
      [currentBox],
      [source("saved-1", [0, 0, 1, 1], ["illustration", "cat-title", "illustration"])],
      0.9
    );

    expect(plan.assignments[0]?.categoryIds).toEqual(["cat-title", "illustration"]);
    expect(plan.conflicts).toEqual([]);
  });

  it("leaves already classified boxes unchanged", () => {
    const plan = planUnclassifiedCategoryBackfill(
      [{ ...currentBox, categoryIds: ["cat-mark"] }],
      [source("saved-1", [0, 0, 1, 1], ["cat-title"])],
      0.9
    );

    expect(plan).toEqual({ assignments: [], unmatchedBoxIds: [], conflicts: [] });
  });

  it("reports conflicting labels from matching source rectangles", () => {
    const plan = planUnclassifiedCategoryBackfill(
      [currentBox],
      [source("saved-title", [0, 0, 1, 1], ["cat-title"]), source("saved-photo", [0, 0, 1, 1], ["photo"])],
      0.9
    );

    expect(plan.assignments).toEqual([]);
    expect(plan.conflicts).toEqual([
      {
        reason: "ambiguous_categories",
        boxId: "current-1",
        sourceBoxIds: ["saved-photo", "saved-title"],
        categoryIdSets: [["cat-title"], ["photo"]]
      }
    ]);
  });

  it("rejects reuse of one source rectangle for multiple current boxes", () => {
    const plan = planUnclassifiedCategoryBackfill(
      [currentBox, { ...currentBox, boxId: "current-2" }],
      [source("saved-1", [0, 0, 1, 1], ["cat-title"])],
      0.9
    );

    expect(plan.conflicts).toContainEqual({ reason: "source_box_reused", sourceBoxId: "saved-1", boxIds: ["current-1", "current-2"] });
  });

  it("reports a current box without a matching source rectangle", () => {
    const plan = planUnclassifiedCategoryBackfill([currentBox], [source("saved-1", [0, 0, 0.5, 0.5], ["cat-title"])], 0.9);

    expect(plan).toEqual({ assignments: [], unmatchedBoxIds: ["current-1"], conflicts: [] });
  });
});
