// AnnotationCanvas と CLI レンダラーで共有する、矩形の描画属性を組み立てる。
import type { AnnotationBox, AnnotationCategory } from "$lib/types/domain";

export type AnnotationRenderImageSize = {
  width: number;
  height: number;
};

export type AnnotationRenderBoxAttrs = {
  x: number;
  y: number;
  width: number;
  height: number;
  stroke: string;
  strokeWidth: number;
  fill: string;
  opacity: number;
  dash: number[];
  draggable: boolean;
};

export type AnnotationRenderBox = {
  box: AnnotationBox;
  attrs: AnnotationRenderBoxAttrs;
};

export type AnnotationRenderOptions = {
  boxes: AnnotationBox[];
  categories: Pick<AnnotationCategory, "id" | "colorMain">[];
  imageSize: AnnotationRenderImageSize;
  selectedBoxIds?: readonly string[];
  selectedGroupMemberBoxIds?: readonly string[];
  sourceBoxId?: string | null;
  dimUnselected?: boolean;
  geometryEditable?: boolean;
  strokeWidth?: number;
  fillOpacity?: number;
};

export const fallbackAnnotationStrokeColor = "rgba(17, 119, 51, 0.8)";
export const fallbackAnnotationFillColor = "rgba(17, 119, 51, 0.1)";

export function buildAnnotationEdgeRenderAttrs(scale: number, selected: boolean): {
  strokeWidth: number;
  pointerLength: number;
  pointerWidth: number;
  hitStrokeWidth: number;
} {
  // Stage の縮小分を打ち消し、Fit 表示でも矢印とクリック範囲を画面上の同じ大きさに保つ。
  return {
    strokeWidth: (selected ? 4 : 3) / scale,
    pointerLength: 16 / scale,
    pointerWidth: 14 / scale,
    hitStrokeWidth: 16 / scale,
  };
}

export function buildAnnotationRenderBoxes(input: AnnotationRenderOptions): AnnotationRenderBox[] {
  const selectedBoxIds = new Set(input.selectedBoxIds ?? []);
  const selectedGroupMemberBoxIds = new Set(input.selectedGroupMemberBoxIds ?? []);
  const dimUnselected = input.dimUnselected && selectedBoxIds.size > 0;
  return sortAnnotationBoxesForRender(input.boxes).map((box: AnnotationBox): AnnotationRenderBox => {
    const category = input.categories.find((item) => item.id === box.categoryIds[0]);
    const sourceBox = input.sourceBoxId === box.boxId;
    const selected = selectedBoxIds.has(box.boxId);
    const groupMember = selectedGroupMemberBoxIds.has(box.boxId) && !selected;
    return {
      box,
      attrs: buildAnnotationBoxRenderAttrs({
        box,
        category,
        imageSize: input.imageSize,
        selected,
        sourceBox,
        groupMember,
        dimmed: dimUnselected && !selected && !sourceBox && !groupMember,
        geometryEditable: input.geometryEditable ?? false,
        strokeWidth: input.strokeWidth,
        fillOpacity: input.fillOpacity,
      }),
    };
  });
}

export function buildAnnotationBoxRenderAttrs(input: {
  box: AnnotationBox;
  category: Pick<AnnotationCategory, "colorMain"> | undefined;
  imageSize: AnnotationRenderImageSize;
  selected: boolean;
  sourceBox: boolean;
  groupMember: boolean;
  dimmed?: boolean;
  geometryEditable: boolean;
  strokeWidth?: number;
  fillOpacity?: number;
}): AnnotationRenderBoxAttrs {
  const rect = annotationBoxPixelRect(input.box, input.imageSize);
  return {
    ...rect,
    stroke: input.sourceBox ? "#dc2626" : (input.category?.colorMain ?? fallbackAnnotationStrokeColor),
    strokeWidth: (input.strokeWidth ?? 2) + (input.sourceBox ? 3 : input.selected ? 1 : 0),
    fill: input.sourceBox ? colorWithAlpha("#dc2626", input.fillOpacity ?? 0.08) : boxFillColor(input.category, input.fillOpacity),
    opacity: input.dimmed ? 0.45 : 1,
    dash: input.sourceBox ? [12, 5] : input.groupMember ? [8, 4] : [],
    draggable: input.geometryEditable,
  };
}

export function sortAnnotationBoxesForRender(boxes: AnnotationBox[]): AnnotationBox[] {
  return [...boxes].sort((left: AnnotationBox, right: AnnotationBox): number => boxArea(right) - boxArea(left));
}

export function annotationBoxPixelRect(box: AnnotationBox, imageSize: AnnotationRenderImageSize): { x: number; y: number; width: number; height: number } {
  const [x1, y1, x2, y2] = box.xyxyNormalized.map(clamp01) as [number, number, number, number];
  const left = Math.min(x1, x2);
  const top = Math.min(y1, y2);
  const right = Math.max(x1, x2);
  const bottom = Math.max(y1, y2);
  return {
    x: left * imageSize.width,
    y: top * imageSize.height,
    width: Math.max(1, (right - left) * imageSize.width),
    height: Math.max(1, (bottom - top) * imageSize.height),
  };
}

export function boxArea(box: AnnotationBox): number {
  const [x1, y1, x2, y2] = box.xyxyNormalized;
  return Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
}

export function boxFillColor(category: Pick<AnnotationCategory, "colorMain"> | undefined, fillOpacity: number = 0.08): string {
  return colorWithAlpha(category?.colorMain ?? fallbackAnnotationFillColor, fillOpacity);
}

export function colorWithAlpha(color: string, alpha: number): string {
  const rgbaMatch = color.match(/^rgba?\(([^)]+)\)$/i);
  if (rgbaMatch !== null) {
    const [red, green, blue] = rgbaMatch[1]
      .split(",")
      .slice(0, 3)
      .map((value: string): string => value.trim());
    return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
  }
  const hexMatch = color.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hexMatch === null) return color;
  const hex =
    hexMatch[1].length === 3
      ? hexMatch[1]
          .split("")
          .map((char: string): string => char + char)
          .join("")
      : hexMatch[1];
  const red = Number.parseInt(hex.slice(0, 2), 16);
  const green = Number.parseInt(hex.slice(2, 4), 16);
  const blue = Number.parseInt(hex.slice(4, 6), 16);
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
