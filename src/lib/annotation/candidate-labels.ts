import type { AnnotationCategory, AnnotationDocument } from "../types/domain";

export function categoriesWithCandidateLabels(
  categories: AnnotationCategory[],
  document: AnnotationDocument,
): AnnotationCategory[] {
  const known = new Set(categories.map((category) => category.id));
  const labels = [
    ...new Set(document.boxes.flatMap((box) => box.categoryIds)),
  ].filter((id) => !known.has(id));
  return [
    ...categories,
    ...labels.map((id, index) => ({
      id,
      name: id,
      colorMain: "#64748b",
      colorBackground: "#f8fafc",
      colorText: "#111827",
      descriptionMarkdown: "",
      sortOrder: categories.length + index,
      isSelectable: false,
    })),
  ];
}
