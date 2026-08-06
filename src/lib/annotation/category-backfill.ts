import type { AnnotationBox } from "$lib/types/domain";

export type SavedCategorySourceBox = {
  sourceBoxId: string;
  xyxyNormalized: [number, number, number, number];
  categoryIds: string[];
};

export type CategoryBackfillAssignment = {
  boxId: string;
  sourceBoxId: string;
  iou: number;
  categoryIds: string[];
};

export type CategoryBackfillConflict =
  | { reason: "ambiguous_categories"; boxId: string; sourceBoxIds: string[]; categoryIdSets: string[][] }
  | { reason: "empty_source_categories"; boxId: string; sourceBoxIds: string[] }
  | { reason: "source_box_reused"; sourceBoxId: string; boxIds: string[] };

export type CategoryBackfillPlan = {
  assignments: CategoryBackfillAssignment[];
  unmatchedBoxIds: string[];
  conflicts: CategoryBackfillConflict[];
};

export function calculateBoxIou(
  left: [number, number, number, number],
  right: [number, number, number, number]
): number {
  const intersectionWidth = Math.max(0, Math.min(left[2], right[2]) - Math.max(left[0], right[0]));
  const intersectionHeight = Math.max(0, Math.min(left[3], right[3]) - Math.max(left[1], right[1]));
  const intersectionArea = intersectionWidth * intersectionHeight;
  const leftArea = Math.max(0, left[2] - left[0]) * Math.max(0, left[3] - left[1]);
  const rightArea = Math.max(0, right[2] - right[0]) * Math.max(0, right[3] - right[1]);
  const unionArea = leftArea + rightArea - intersectionArea;
  return unionArea === 0 ? 0 : intersectionArea / unionArea;
}

export function planUnclassifiedCategoryBackfill(
  currentBoxes: AnnotationBox[],
  sourceBoxes: SavedCategorySourceBox[],
  iouThreshold: number
): CategoryBackfillPlan {
  if (!Number.isFinite(iouThreshold) || iouThreshold < 0 || iouThreshold >= 1) {
    throw new Error("IoU threshold must be a finite number from 0 (inclusive) to 1 (exclusive).");
  }

  const assignments: CategoryBackfillAssignment[] = [];
  const unmatchedBoxIds: string[] = [];
  const conflicts: CategoryBackfillConflict[] = [];

  for (const box of currentBoxes) {
    if (box.categoryIds.length !== 0) continue;
    const candidates = sourceBoxes
      .map((source) => ({ source, iou: calculateBoxIou(box.xyxyNormalized, source.xyxyNormalized) }))
      .filter((candidate) => candidate.iou > iouThreshold)
      .sort((left, right) => right.iou - left.iou || left.source.sourceBoxId.localeCompare(right.source.sourceBoxId));

    if (candidates.length === 0) {
      unmatchedBoxIds.push(box.boxId);
      continue;
    }

    const categorySets = new Map<string, string[]>();
    for (const candidate of candidates) {
      const categoryIds = normalizeCategoryIds(candidate.source.categoryIds);
      categorySets.set(categoryIds.join("\u0000"), categoryIds);
    }
    if (categorySets.has("")) {
      conflicts.push({ reason: "empty_source_categories", boxId: box.boxId, sourceBoxIds: candidates.map(({ source }) => source.sourceBoxId) });
      continue;
    }
    if (categorySets.size !== 1) {
      conflicts.push({
        reason: "ambiguous_categories",
        boxId: box.boxId,
        sourceBoxIds: candidates.map(({ source }) => source.sourceBoxId),
        categoryIdSets: [...categorySets.values()].sort(compareCategorySets)
      });
      continue;
    }

    const best = candidates[0];
    assignments.push({
      boxId: box.boxId,
      sourceBoxId: best.source.sourceBoxId,
      iou: best.iou,
      categoryIds: [...categorySets.values()][0]
    });
  }

  const assignmentsBySource = new Map<string, CategoryBackfillAssignment[]>();
  for (const assignment of assignments) {
    const values = assignmentsBySource.get(assignment.sourceBoxId) ?? [];
    values.push(assignment);
    assignmentsBySource.set(assignment.sourceBoxId, values);
  }
  for (const [sourceBoxId, values] of assignmentsBySource) {
    if (values.length > 1) {
      conflicts.push({ reason: "source_box_reused", sourceBoxId, boxIds: values.map(({ boxId }) => boxId).sort() });
    }
  }

  return {
    assignments: assignments.sort((left, right) => left.boxId.localeCompare(right.boxId)),
    unmatchedBoxIds: unmatchedBoxIds.sort(),
    conflicts
  };
}

function normalizeCategoryIds(categoryIds: string[]): string[] {
  return [...new Set(categoryIds)].sort();
}

function compareCategorySets(left: string[], right: string[]): number {
  return left.join("\u0000").localeCompare(right.join("\u0000"));
}
