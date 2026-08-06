import { normalizeBoxesForSave } from "../../annotation/geometry";
import type { AnnotationBox, AnnotationDocument } from "../../types/domain";
import type { ImportParserInput } from "./types";
import { assertRecord, readNullableNumber } from "./shared";

export function parseAzureLayoutToAnnotationDocument(input: ImportParserInput): AnnotationDocument {
  // Azure layout の paragraphs/figures/tables を box 化し、画像情報とカテゴリを annotation document に揃える。
  const payload = assertRecord(input.payload);
  const firstPage = Array.isArray(payload.pages) ? assertRecord(payload.pages[0]) : {};
  const imageWidth = readNullableNumber(payload.imageWidth) ?? readNullableNumber(firstPage.width);
  const imageHeight = readNullableNumber(payload.imageHeight) ?? readNullableNumber(firstPage.height);
  const boxes: AnnotationBox[] = [];

  for (const key of ["paragraphs", "figures", "tables"] as const) {
    const items = payload[key];
    if (!Array.isArray(items)) continue;
    items.forEach((item: unknown, index: number) => {
      const record = assertRecord(item);
      const xyxy = readAzureXyxy(record, imageWidth, imageHeight);
      if (xyxy === null) return;
      boxes.push({
        boxId: `${key}-${index}`,
        xyxyNormalized: xyxy,
        categoryIds: [key === "paragraphs" ? "cat-paragraph" : key === "figures" ? "cat-figure" : "cat-table"],
        confidence: readNullableNumber(record.confidence) ?? 1,
        text: typeof record.content === "string" ? record.content : null
      });
    });
  }

  return {
    documentFolder: input.documentFolder,
    pageFileName: input.pageFileName,
    imageUrl: input.imageUrl,
    imageWidth,
    imageHeight,
    boxes: normalizeBoxesForSave(boxes),
    groups: [],
    edges: []
  };
}

function readAzureXyxy(record: Record<string, unknown>, imageWidth: number | null, imageHeight: number | null): [number, number, number, number] | null {
  // Azure の polygon 位置は item 直下と boundingRegions の両方にあり得るため、順に探索する。
  const directPolygon = Array.isArray(record.polygon) ? record.polygon : Array.isArray(record.boundingPolygon) ? record.boundingPolygon : null;
  if (directPolygon !== null) return polygonToXyxy(directPolygon, imageWidth, imageHeight);

  const boundingRegions = Array.isArray(record.boundingRegions) ? record.boundingRegions : [];
  for (const region of boundingRegions) {
    const polygon = assertRecord(region).polygon;
    if (!Array.isArray(polygon)) continue;
    const xyxy = polygonToXyxy(polygon, imageWidth, imageHeight);
    if (xyxy !== null) return xyxy;
  }
  return null;
}

function polygonToXyxy(polygon: unknown[], imageWidth: number | null, imageHeight: number | null): [number, number, number, number] | null {
  // polygon の点列から外接 xyxy を作り、必要なら pixel 座標を正規化座標へ変換する。
  const points = readPolygonPoints(polygon);
  if (points.length === 0) return null;
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const rawXyxy: [number, number, number, number] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  // Azure の polygon は pixel 座標と 0..1 の正規化座標が混在するため、1 を超える値があれば画像サイズで割る。
  if (imageWidth !== null && imageHeight !== null && Math.max(...rawXyxy) > 1) {
    return [rawXyxy[0] / imageWidth, rawXyxy[1] / imageHeight, rawXyxy[2] / imageWidth, rawXyxy[3] / imageHeight];
  }
  return rawXyxy;
}

function readPolygonPoints(polygon: unknown[]): Array<{ x: number; y: number }> {
  if (polygon.every((value: unknown) => typeof value === "number")) {
    const points: Array<{ x: number; y: number }> = [];
    for (let index = 0; index + 1 < polygon.length; index += 2) {
      points.push({ x: Number(polygon[index]), y: Number(polygon[index + 1]) });
    }
    return points;
  }

  return polygon
    .map((point: unknown) => assertRecord(point))
    .map((point: Record<string, unknown>) => ({ x: Number(point.x), y: Number(point.y) }))
    .filter((point: { x: number; y: number }) => Number.isFinite(point.x) && Number.isFinite(point.y));
}
