// メタデータと登録済み一覧の差分を作り、ブラウザへ返すプレビューを検証する。
import { isRecord, hasOnlyKeys } from "./annotation/annotation-payload";
import type {
  DocumentRecord,
  DocumentPageRecord,
  MetadataDocumentInput,
  MetadataDocumentField,
  MetadataChangeStatus,
  MetadataChangeCounts,
  MetadataDocumentChange,
  MetadataImportPreview,
} from "./types/domain";

export const metadataDocumentFields = [
  "title",
  "creator",
  "repository",
  "collectionName",
  "documentType",
  "thumbnailFileName",
  "pageCount",
] as const satisfies readonly MetadataDocumentField[];
export const metadataChangeStatuses = [
  "added",
  "updated",
  "unchanged",
  "retained",
] as const satisfies readonly MetadataChangeStatus[];

function emptyCounts(): MetadataChangeCounts {
  return { added: 0, updated: 0, unchanged: 0, retained: 0 };
}

export function buildMetadataImportChanges(
  inputs: MetadataDocumentInput[],
  existingDocuments: DocumentRecord[],
  existingPages: DocumentPageRecord[],
): Omit<MetadataImportPreview, "fingerprint"> {
  const inputByFolder = new Map(
    inputs.map((document) => [document.folderName, document]),
  );
  const existingByFolder = new Map(
    existingDocuments.map((document) => [document.folderName, document]),
  );
  const pagesByDocument = new Map<string, DocumentPageRecord[]>();
  for (const page of existingPages) {
    const pages = pagesByDocument.get(page.documentId) ?? [];
    pages.push(page);
    pagesByDocument.set(page.documentId, pages);
  }
  const folders = [
    ...new Set([...inputByFolder.keys(), ...existingByFolder.keys()]),
  ].sort();
  const documents: MetadataDocumentChange[] = folders.map((folderName) => {
    const input = inputByFolder.get(folderName);
    const existing = existingByFolder.get(folderName);
    const currentPages =
      existing === undefined ? [] : (pagesByDocument.get(existing.id) ?? []);
    const fields: MetadataDocumentChange["fields"] = [];
    const pages: MetadataDocumentChange["pages"] = [];
    let unchangedPageCount = 0;
    if (input === undefined) {
      for (const page of currentPages)
        pages.push({
          fileName: page.fileName,
          status: "retained",
          beforeOrder: page.pageOrder,
          afterOrder: page.pageOrder,
        });
    } else {
      const currentByName = new Map(
        currentPages.map((page) => [page.fileName, page]),
      );
      const inputNames = new Set(input.pages.map((page) => page.fileName));
      for (const page of input.pages) {
        const before = currentByName.get(page.fileName);
        if (before === undefined)
          pages.push({
            fileName: page.fileName,
            status: "added",
            beforeOrder: null,
            afterOrder: page.pageOrder,
          });
        else if (before.pageOrder !== page.pageOrder)
          pages.push({
            fileName: page.fileName,
            status: "updated",
            beforeOrder: before.pageOrder,
            afterOrder: page.pageOrder,
          });
        else unchangedPageCount += 1;
      }
      for (const page of currentPages)
        if (!inputNames.has(page.fileName))
          pages.push({
            fileName: page.fileName,
            status: "retained",
            beforeOrder: page.pageOrder,
            afterOrder: page.pageOrder,
          });
      const after = {
        ...input,
        pageCount:
          currentPages.length +
          pages.filter((page) => page.status === "added").length,
      };
      for (const field of metadataDocumentFields) {
        const before = existing?.[field] ?? null;
        if (before !== after[field])
          fields.push({ field, before, after: after[field] });
      }
    }
    pages.sort((a, b) => a.fileName.localeCompare(b.fileName));
    const status: MetadataChangeStatus =
      input === undefined
        ? "retained"
        : existing === undefined
          ? "added"
          : fields.length > 0 ||
              pages.some((page) => page.status !== "retained")
            ? "updated"
            : "unchanged";
    return { folderName, status, fields, pages, unchangedPageCount };
  });
  return { documents, counts: countChanges(documents) };
}

function countChanges(
  documents: MetadataDocumentChange[],
): MetadataImportPreview["counts"] {
  const counts = { documents: emptyCounts(), pages: emptyCounts() };
  for (const document of documents) {
    counts.documents[document.status] += 1;
    counts.pages.unchanged += document.unchangedPageCount;
    for (const page of document.pages) counts.pages[page.status] += 1;
  }
  return counts;
}

export function hasMetadataImportChanges(
  preview: MetadataImportPreview,
): boolean {
  return (
    preview.counts.documents.added +
      preview.counts.documents.updated +
      preview.counts.pages.added +
      preview.counts.pages.updated >
    0
  );
}

export function parseMetadataImportPreview(
  value: unknown,
): MetadataImportPreview | null {
  return isMetadataImportPreview(value) ? value : null;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
function isCounts(value: unknown): value is MetadataChangeCounts {
  return (
    isRecord(value) &&
    hasOnlyKeys(value, [...metadataChangeStatuses]) &&
    metadataChangeStatuses.every((status) =>
      isNonNegativeInteger(value[status]),
    )
  );
}
function isFieldChange(
  value: unknown,
): value is MetadataDocumentChange["fields"][number] {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, ["field", "before", "after"]) ||
    !metadataDocumentFields.some((field) => field === value.field)
  )
    return false;
  return value.field === "pageCount"
    ? (value.before === null || isNonNegativeInteger(value.before)) &&
        isNonNegativeInteger(value.after)
    : (value.before === null || typeof value.before === "string") &&
        typeof value.after === "string";
}
function isPageChange(
  value: unknown,
): value is MetadataDocumentChange["pages"][number] {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, ["fileName", "status", "beforeOrder", "afterOrder"]) ||
    typeof value.fileName !== "string" ||
    value.fileName === "" ||
    !isNonNegativeInteger(value.afterOrder)
  )
    return false;
  if (value.status === "added") return value.beforeOrder === null;
  if (!isNonNegativeInteger(value.beforeOrder)) return false;
  return value.status === "updated"
    ? value.beforeOrder !== value.afterOrder
    : value.status === "retained" && value.beforeOrder === value.afterOrder;
}
function isDocumentChange(value: unknown): value is MetadataDocumentChange {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, [
      "folderName",
      "status",
      "fields",
      "pages",
      "unchangedPageCount",
    ]) ||
    typeof value.folderName !== "string" ||
    value.folderName === "" ||
    !metadataChangeStatuses.some((status) => status === value.status) ||
    !isNonNegativeInteger(value.unchangedPageCount) ||
    !Array.isArray(value.fields) ||
    !Array.isArray(value.pages)
  )
    return false;
  const fields = value.fields;
  const pages = value.pages;
  return (
    fields.every(isFieldChange) &&
    pages.every(isPageChange) &&
    new Set(fields.map((change) => change.field)).size === fields.length &&
    new Set(pages.map((page) => page.fileName)).size === pages.length
  );
}
function isMetadataImportPreview(
  value: unknown,
): value is MetadataImportPreview {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, ["fingerprint", "counts", "documents"]) ||
    typeof value.fingerprint !== "string" ||
    !/^[a-f0-9]{64}$/.test(value.fingerprint) ||
    !isRecord(value.counts) ||
    !hasOnlyKeys(value.counts, ["documents", "pages"]) ||
    !isCounts(value.counts.documents) ||
    !isCounts(value.counts.pages) ||
    !Array.isArray(value.documents) ||
    !value.documents.every(isDocumentChange)
  )
    return false;
  if (
    new Set(value.documents.map((document) => document.folderName)).size !==
    value.documents.length
  )
    return false;
  const expected = countChanges(value.documents);
  const documentCounts = value.counts.documents;
  const pageCounts = value.counts.pages;
  return metadataChangeStatuses.every(
    (status) =>
      documentCounts[status] === expected.documents[status] &&
      pageCounts[status] === expected.pages[status],
  );
}
