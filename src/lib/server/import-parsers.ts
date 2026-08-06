import { normalizeBoxesForSave } from "$lib/annotation/geometry";
import { parseAzureLayoutToAnnotationDocument } from "$lib/server/import-parser/azure-layout";
import { parseBoxJsonToAnnotationDocument } from "$lib/server/import-parser/box-json";
import { parseSavedPayloadToAnnotationDocument } from "$lib/server/import-parser/saved-payload";
import type { ImportParserInput } from "$lib/server/import-parser/types";
import type { AnnotationDocument, AnnotationImportSnapshotPayload } from "$lib/types/domain";

export function parseImportedAnnotationDocument(input: ImportParserInput): AnnotationDocument {
  // import source の parser type に応じて payload 変換を振り分け、未対応 type は 400 にする。
  if (input.parserType === "box_json") {
    return parseBoxJsonToAnnotationDocument(input);
  }
  if (input.parserType === "saved_payload") {
    return parseSavedPayloadToAnnotationDocument(input);
  }
  return parseAzureLayoutToAnnotationDocument(input);
}

export function toImportSnapshotPayload(document: AnnotationDocument): AnnotationImportSnapshotPayload {
  // snapshot 保存時は imageUrl を持たず、page 情報と annotation 本体だけを JSON 化する。
  return {
    documentFolder: document.documentFolder,
    pageFileName: document.pageFileName,
    imageWidth: document.imageWidth,
    imageHeight: document.imageHeight,
    boxes: normalizeBoxesForSave(document.boxes),
    groups: document.groups,
    edges: document.edges
  };
}
