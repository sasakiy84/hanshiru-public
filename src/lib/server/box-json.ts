// 共通box_jsonの境界で全フィールドを検証し、矩形候補へ変換する。
import { normalizeBoxesForSave } from "../annotation/geometry";
import type { AnnotationBox, AnnotationDocument } from "../types/domain";

export function parseBoxJsonDocument(input: {
  documentFolder: string;
  pageFileName: string;
  imageUrl: string;
  payload: unknown;
}): AnnotationDocument {
  const payload = input.payload;
  if (!isRecord(payload) || !Array.isArray(payload.boxes))
    throw new Error("box_json requires a boxes array");
  for (const key of ["annotations", "groups", "edges", "relations"]) {
    if (payload[key] !== undefined)
      throw new Error("box_json accepts rectangle candidates only");
  }
  const boxes = payload.boxes.map(parseBox);
  if (new Set(boxes.map((box) => box.boxId)).size !== boxes.length)
    throw new Error("Duplicate box ID");
  return {
    documentFolder: input.documentFolder,
    pageFileName: input.pageFileName,
    imageUrl: input.imageUrl,
    imageWidth: readDimension(payload.imageWidth),
    imageHeight: readDimension(payload.imageHeight),
    boxes: normalizeBoxesForSave(boxes),
    groups: [],
    edges: [],
  };
}

function parseBox(value: unknown, index: number): AnnotationBox {
  if (!isRecord(value)) throw new Error("Invalid box");
  const fields = [
    "boxId",
    "xyxyNormalized",
    "categoryIds",
    "confidence",
    "text",
  ];
  if (Object.keys(value).some((key) => !fields.includes(key)))
    throw new Error("Unsupported box field");
  const coordinates = value.xyxyNormalized;
  if (
    !Array.isArray(coordinates) ||
    coordinates.length !== 4 ||
    !coordinates.every(
      (part) =>
        typeof part === "number" &&
        Number.isFinite(part) &&
        part >= 0 &&
        part <= 1,
    ) ||
    coordinates[0] >= coordinates[2] ||
    coordinates[1] >= coordinates[3]
  )
    throw new Error("Invalid normalized rectangle");
  if (
    !Array.isArray(value.categoryIds) ||
    !value.categoryIds.every((id) => typeof id === "string" && id.trim() !== "")
  )
    throw new Error("Invalid labels");
  const boxId =
    value.boxId === undefined ? `candidate-box-${index + 1}` : value.boxId;
  if (typeof boxId !== "string" || boxId.trim() === "")
    throw new Error("Invalid box ID");
  const confidence = value.confidence === undefined ? 1 : value.confidence;
  if (
    typeof confidence !== "number" ||
    !Number.isFinite(confidence) ||
    confidence < 0 ||
    confidence > 1
  )
    throw new Error("Invalid confidence");
  const text = value.text ?? null;
  if (text !== null && typeof text !== "string")
    throw new Error("Invalid text");
  return {
    boxId,
    xyxyNormalized: [
      coordinates[0],
      coordinates[1],
      coordinates[2],
      coordinates[3],
    ],
    categoryIds: value.categoryIds,
    confidence,
    text,
  };
}

function readDimension(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0)
    throw new Error("Invalid image dimension");
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
