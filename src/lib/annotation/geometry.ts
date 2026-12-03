import type { AnnotationBox } from "../types/domain";

export type ImageCoordinatePoint = { x: number; y: number };
export type ImageCoordinateRange = { x1: number; y1: number; x2: number; y2: number };
export type ScaledImageRect = { x: number; y: number; width: number; height: number; scaleX: number; scaleY: number };

export function normalizeXyxy(value: [number, number, number, number]): [number, number, number, number] {
  // 入力順が逆の座標でも保存形式を左上、右下の 0..1 範囲へ揃える。
  const x1 = clamp01(Math.min(value[0], value[2]));
  const y1 = clamp01(Math.min(value[1], value[3]));
  const x2 = clamp01(Math.max(value[0], value[2]));
  const y2 = clamp01(Math.max(value[1], value[3]));
  return [x1, y1, x2, y2];
}

export function normalizeBoxesForSave(boxes: AnnotationBox[]): AnnotationBox[] {
  // 保存前に box の座標、カテゴリ重複、並び順を正規化し、差分比較を安定させる。
  return boxes
    .map((box: AnnotationBox) => ({
      boxId: box.boxId,
      xyxyNormalized: normalizeXyxy(box.xyxyNormalized),
      categoryIds: [...new Set(box.categoryIds)].sort(),
      confidence: Number.isFinite(box.confidence) ? box.confidence : 1,
      text: box.text === "" ? null : box.text
    }))
    .sort((left: AnnotationBox, right: AnnotationBox) => left.boxId.localeCompare(right.boxId));
}

export function areAnnotationBoxesEquivalent(left: AnnotationBox[], right: AnnotationBox[]): boolean {
  return JSON.stringify(normalizeBoxesForSave(left)) === JSON.stringify(normalizeBoxesForSave(right));
}

// 範囲選択は仕様として完全包含ではなく、辺接触を含む交差を選択対象にする。
export function retrieveBoxesIntersectingRange(boxes: AnnotationBox[], range: ImageCoordinateRange): string[] {
  // ドラッグ範囲と少しでも交差する box を選択対象にする。範囲座標は先に正規化する。
  const normalizedRange = normalizeRange(range);
  return boxes
    .filter((box: AnnotationBox) => {
      const [x1, y1, x2, y2] = normalizeXyxy(box.xyxyNormalized);
      return x1 <= normalizedRange.x2 && x2 >= normalizedRange.x1 && y1 <= normalizedRange.y2 && y2 >= normalizedRange.y1;
    })
    .map((box: AnnotationBox) => box.boxId);
}

export function pointToNormalizedBox(point: ImageCoordinatePoint, widthRatio: number, heightRatio: number): [number, number, number, number] {
  return normalizeXyxy([point.x - widthRatio / 2, point.y - heightRatio / 2, point.x + widthRatio / 2, point.y + heightRatio / 2]);
}

export function scaledImageRectToNormalizedBox(rect: ScaledImageRect, imageSize: { width: number; height: number }): [number, number, number, number] {
  // Konva Transformer の一時 scale を実寸へ焼き込み、反転や画像外への変形も保存座標へ正規化する。
  const scaledWidth = rect.width * rect.scaleX;
  const scaledHeight = rect.height * rect.scaleY;
  return normalizeXyxy([
    rect.x / imageSize.width,
    rect.y / imageSize.height,
    (rect.x + scaledWidth) / imageSize.width,
    (rect.y + scaledHeight) / imageSize.height
  ]);
}

function normalizeRange(range: ImageCoordinateRange): ImageCoordinateRange {
  // ドラッグ方向に依存しないよう、矩形範囲を左上と右下の形式に並べ替える。
  return {
    x1: clamp01(Math.min(range.x1, range.x2)),
    y1: clamp01(Math.min(range.y1, range.y2)),
    x2: clamp01(Math.max(range.x1, range.x2)),
    y2: clamp01(Math.max(range.y1, range.y2))
  };
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function moveSelectedBoxesWithinImage(boxes: AnnotationBox[], selectedBoxIds: string[], delta: ImageCoordinatePoint): AnnotationBox[] {
  // 各矩形の大きさを保ち、選択対象だけを画像内へ移動する。変化がなければ同じ配列を返す。
  const selectedIds = new Set(selectedBoxIds);
  let changed = false;
  const moved = boxes.map((box): AnnotationBox => {
    if (!selectedIds.has(box.boxId)) return box;
    const [x1, y1, x2, y2] = box.xyxyNormalized;
    const width = Math.max(0, x2 - x1);
    const height = Math.max(0, y2 - y1);
    const nextX1 = Math.min(1 - width, Math.max(0, x1 + delta.x));
    const nextY1 = Math.min(1 - height, Math.max(0, y1 + delta.y));
    const coordinates: AnnotationBox["xyxyNormalized"] = [nextX1, nextY1, nextX1 + width, nextY1 + height];
    if (coordinates.every((value, index) => value === box.xyxyNormalized[index])) return box;
    changed = true;
    return { ...box, xyxyNormalized: coordinates };
  });
  return changed ? moved : boxes;
}
