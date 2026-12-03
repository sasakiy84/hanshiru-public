import type { AnnotationBox } from "../types/domain";

export function boxCategorySelectionState(
  boxes: AnnotationBox[],
  categoryId: string,
): "none" | "some" | "all" {
  const matching = boxes.filter((box) =>
    box.categoryIds.includes(categoryId),
  ).length;
  if (matching === 0) return "none";
  return matching === boxes.length ? "all" : "some";
}

export function toggleBoxCategory(
  boxes: AnnotationBox[],
  boxIds: readonly string[],
  categoryId: string,
): AnnotationBox[] {
  const targets = new Set(boxIds);
  const selected = boxes.filter((box) => targets.has(box.boxId));
  const remove = boxCategorySelectionState(selected, categoryId) === "all";
  return boxes.map((box) => {
    if (!targets.has(box.boxId)) return box;
    return {
      ...box,
      categoryIds: remove
        ? box.categoryIds.filter((id) => id !== categoryId)
        : [...new Set([...box.categoryIds, categoryId])],
    };
  });
}
