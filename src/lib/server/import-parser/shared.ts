import type { AnnotationBox } from "../../types/domain";

export function parseBox(value: unknown): AnnotationBox {
  // import parser 共通の box 読み取りを行い、座標、カテゴリ、信頼度、text を安全な既定値へ寄せる。
  const box = assertRecord(value);
  const xyxy = Array.isArray(box.xyxyNormalized) ? box.xyxyNormalized : Array.isArray(box.xyxy_normalized) ? box.xyxy_normalized : [0, 0, 0.1, 0.1];
  const categoryIds = readBoxCategoryIds(box);
  return {
    boxId: typeof box.boxId === "string" ? box.boxId : typeof box.box_id === "string" ? box.box_id : crypto.randomUUID(),
    xyxyNormalized: toXyxy(xyxy),
    categoryIds,
    confidence: readNullableNumber(box.confidence) ?? readNullableNumber(box.conf) ?? 1,
    text: typeof box.text === "string" ? box.text : null
  };
}

export function readBoxCategoryIds(box: Record<string, unknown>): string[] {
  // 現行 categoryIds と demo 保存形式の class を受け入れ、空配列なら未分類扱いにする。
  const categoryIds = Array.isArray(box.categoryIds) ? box.categoryIds : Array.isArray(box.category_ids) ? box.category_ids : null;
  if (categoryIds !== null) {
    return categoryIds.filter((categoryId: unknown): categoryId is string => typeof categoryId === "string");
  }
  const classLabels = typeof box.class === "string" ? [box.class] : Array.isArray(box.class) ? box.class : [];
  return classLabels
    .filter((classLabel: unknown): classLabel is string => typeof classLabel === "string")
    .map((classLabel: string): string => classLabel.trim())
    .filter((classLabel: string): boolean => classLabel !== "");
}

export function readNullableNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function readString(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

export function readArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function assertRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
}

function toXyxy(value: unknown[]): [number, number, number, number] {
  return [Number(value[0] ?? 0), Number(value[1] ?? 0), Number(value[2] ?? 0), Number(value[3] ?? 0)];
}
