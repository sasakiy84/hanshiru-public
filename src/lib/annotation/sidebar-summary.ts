// サイドバーの件数集計、カテゴリ絞り込み、矩形の表示順を計算する。
import type {
  AnnotationBox,
  AnnotationCategory,
  AnnotationRelationType,
} from "../types/domain";
import { boxArea } from "./rendering";

export type BoxSortOrder =
  | "document"
  | "area_asc"
  | "area_desc"
  | "coordinate_asc"
  | "coordinate_desc";
export type AnnotationCount = {
  key: string;
  name: string;
  count: number;
  color: string;
};

export function buildCategoryCountSummary(
  boxes: AnnotationBox[],
  categories: AnnotationCategory[],
  labels: { uncategorized: string },
): AnnotationCount[] {
  const counts = new Map<string, AnnotationCount>();
  for (const category of categories) {
    if (!category.isSelectable) continue;
    counts.set(category.id, {
      key: category.id,
      name: category.name,
      color: category.colorMain,
      count: 0,
    });
  }
  counts.set("__uncategorized__", {
    key: "__uncategorized__",
    name: labels.uncategorized,
    color: "#64748b",
    count: 0,
  });
  for (const box of boxes) {
    const keys =
      box.categoryIds.length === 0 ? ["__uncategorized__"] : box.categoryIds;
    for (const key of new Set(keys)) {
      const current = counts.get(key);
      if (current !== undefined) {
        current.count += 1;
        continue;
      }
      const category = categories.find((item) => item.id === key);
      counts.set(key, {
        key,
        name:
          key === "__uncategorized__"
            ? labels.uncategorized
            : (category?.name ?? key),
        color: category?.colorMain ?? "#64748b",
        count: 1,
      });
    }
  }
  return [...counts.values()].sort(compareCounts);
}

export function buildGraphTypeCountSummary(
  typeIdLists: string[][],
  typeOptions: Array<Pick<AnnotationRelationType, "id" | "name" | "colorMain">>,
): AnnotationCount[] {
  const counts = new Map<string, number>();
  for (const typeIds of typeIdLists) {
    for (const id of typeIds) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return typeOptions
    .flatMap((type): AnnotationCount[] => {
      const count = counts.get(type.id) ?? 0;
      return count === 0
        ? []
        : [{ key: type.id, name: type.name, color: type.colorMain, count }];
    })
    .sort(compareCounts);
}

export function filterAndSortAnnotationBoxes(
  boxes: AnnotationBox[],
  categoryFilter: readonly string[] | null,
  sortOrder: BoxSortOrder,
): AnnotationBox[] {
  const selected = categoryFilter === null ? null : new Set(categoryFilter);
  const filtered = boxes.filter((box) => {
    if (selected === null) return true;
    if (box.categoryIds.length === 0) return selected.has("__uncategorized__");
    return box.categoryIds.some((id) => selected.has(id));
  });
  if (sortOrder === "document") return filtered;
  return filtered.sort((left, right) => {
    if (sortOrder === "area_asc") return boxArea(left) - boxArea(right);
    if (sortOrder === "area_desc") return boxArea(right) - boxArea(left);
    const [leftX, leftY] = left.xyxyNormalized;
    const [rightX, rightY] = right.xyxyNormalized;
    const coordinates = leftY - rightY || leftX - rightX;
    return sortOrder === "coordinate_desc" ? -coordinates : coordinates;
  });
}

function compareCounts(left: AnnotationCount, right: AnnotationCount): number {
  return right.count - left.count || left.name.localeCompare(right.name);
}
