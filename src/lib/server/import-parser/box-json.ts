import { normalizeBoxesForSave } from "../../annotation/geometry";
import type { AnnotationDocument } from "../../types/domain";
import type { ImportParserInput } from "./types";
import { assertRecord, parseBox, readNullableNumber } from "./shared";

export function parseBoxJsonToAnnotationDocument(input: ImportParserInput): AnnotationDocument {
  // 汎用 box JSON を annotation document に変換し、保存前と同じ正規化を通す。
  const payload = assertRecord(input.payload);
  const boxes = Array.isArray(payload.boxes) ? payload.boxes.map((value: unknown) => parseBox(value)) : [];
  return {
    documentFolder: input.documentFolder,
    pageFileName: input.pageFileName,
    imageUrl: input.imageUrl,
    imageWidth: readNullableNumber(payload.imageWidth),
    imageHeight: readNullableNumber(payload.imageHeight),
    boxes: normalizeBoxesForSave(boxes),
    groups: [],
    edges: []
  };
}
