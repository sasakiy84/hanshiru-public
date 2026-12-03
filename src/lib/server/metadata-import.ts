import { readFile } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { isSafeDatasetPathSegment } from "$lib/server/dataset-files";
import { MetadataImportError } from "./metadata-errors";
import type { MetadataDocumentInput } from "$lib/types/domain";

type DocumentListEntry = {
  folderName: string;
  title: string;
  creator: string;
  repository: string;
  collectionName: string;
  documentType: string;
  thumbnailFileName: string;
};

const documentKeys = ["folderName", "title", "creator", "repository", "collectionName", "documentType", "thumbnailFileName"];

export function parseMetadataDocumentFromPayload(documentFolder: string, listEntry: Partial<DocumentListEntry>, payload: unknown): MetadataDocumentInput {
  const record = readRecord(payload, [...documentKeys, "pages"]);
  if (!Array.isArray(record.pages)) throw new MetadataImportError("invalid_format", "metadata requires a pages array");
  const folderName = readText(record, "folderName", documentFolder);
  if (folderName !== documentFolder) throw new MetadataImportError("invalid_format", "metadata document folder does not match its directory");
  const pages = record.pages.map((page: unknown, index: number) => parsePage(page, index + 1));
  if (new Set(pages.map((page) => page.fileName)).size !== pages.length) throw new MetadataImportError("invalid_format", "metadata contains duplicate page file names");
  return {
    folderName,
    title: readText(record, "title", listEntry.title ?? folderName),
    creator: readText(record, "creator", listEntry.creator ?? ""),
    repository: readText(record, "repository", listEntry.repository ?? ""),
    collectionName: readText(record, "collectionName", listEntry.collectionName ?? ""),
    documentType: readText(record, "documentType", listEntry.documentType ?? ""),
    thumbnailFileName: readText(record, "thumbnailFileName", listEntry.thumbnailFileName || pages[0]?.fileName || ""),
    pages
  };
}

export function parseDocumentListPayload(payload: unknown): DocumentListEntry[] {
  const record = readRecord(payload, ["documents"]);
  if (!Array.isArray(record.documents)) throw new MetadataImportError("invalid_format", "metadata requires a documents array");
  const documents = record.documents.map((value: unknown): DocumentListEntry => {
    const document = readRecord(value, documentKeys);
    const folderName = readText(document, "folderName", "");
    if (!isSafeDatasetPathSegment(folderName)) throw new MetadataImportError("invalid_format", "metadata document folder is invalid");
    return {
      folderName,
      title: readText(document, "title", folderName),
      creator: readText(document, "creator", ""),
      repository: readText(document, "repository", ""),
      collectionName: readText(document, "collectionName", ""),
      documentType: readText(document, "documentType", ""),
      thumbnailFileName: readText(document, "thumbnailFileName", "")
    };
  });
  if (new Set(documents.map((document) => document.folderName)).size !== documents.length) throw new MetadataImportError("invalid_format", "metadata contains duplicate document folders");
  return documents;
}

export async function loadMetadataDocuments(metadataSource: string): Promise<MetadataDocumentInput[]> {
  const source = createMetadataSource(metadataSource);
  let fileName = "metadata/all-documents.json";
  try {
    const documents = parseDocumentListPayload(await source.read("all-documents.json"));
    const imported: MetadataDocumentInput[] = [];
    for (const document of documents) {
      fileName = `metadata/${document.folderName}/metadata.json`;
      const payload = await source.read(document.folderName, "metadata.json");
      imported.push(parseMetadataDocumentFromPayload(document.folderName, document, payload));
    }
    return imported;
  } catch (caught) {
    if (caught instanceof MetadataImportError) throw new MetadataImportError(caught.code, caught.message, fileName);
    throw caught;
  }
}

function createMetadataSource(metadataSource: string): { read: (...pathSegments: string[]) => Promise<unknown> } {
  if (/^https?:\/\//.test(metadataSource)) {
    const baseUrl = metadataSource.replace(/\/$/, "");
    return {
      read: async (...pathSegments: string[]): Promise<unknown> =>
        fetchJson(`${baseUrl}/metadata/${pathSegments.map(encodeURIComponent).join("/")}`),
    };
  }
  const datasetRoot = isAbsolute(metadataSource) ? metadataSource : resolve(metadataSource);
  const metadataRoot = resolve(datasetRoot, "metadata");
  return {
    read: async (...pathSegments: string[]): Promise<unknown> => {
      if (!pathSegments.every(isSafeDatasetPathSegment)) {
        throw new MetadataImportError("invalid_format", "metadata path is invalid");
      }
      let payload: string;
      try { payload = await readFile(resolve(metadataRoot, ...pathSegments), "utf8"); }
      catch { throw new MetadataImportError("unavailable", "metadata file could not be read"); }
      try { return JSON.parse(payload) as unknown; }
      catch (caught) {
        if (caught instanceof SyntaxError) throw new MetadataImportError("invalid_json", "metadata JSON could not be parsed");
        throw caught;
      }
    },
  };
}

function parsePage(value: unknown, fallbackOrder: number): MetadataDocumentInput["pages"][number] {
  const page = readRecord(value, ["fileName", "pageOrder", "width", "height"]);
  const fileName = readText(page, "fileName", "");
  if (!isSafeDatasetPathSegment(fileName)) throw new MetadataImportError("invalid_format", "metadata page file name is invalid");
  const pageOrder = page.pageOrder ?? fallbackOrder;
  if (typeof pageOrder !== "number" || !Number.isInteger(pageOrder) || pageOrder < 0) throw new MetadataImportError("invalid_format", "metadata page order is invalid");
  return { fileName, pageOrder, width: readDimension(page.width), height: readDimension(page.height) };
}

async function fetchJson(url: string): Promise<unknown> {
  let response: Response;
  try { response = await fetch(url); }
  catch { throw new MetadataImportError("unavailable", "metadata request failed"); }
  if (!response.ok) throw new MetadataImportError("unavailable", `metadata fetch failed: ${response.status}`);
  try { return await response.json() as unknown; }
  catch (caught) {
    if (caught instanceof SyntaxError) throw new MetadataImportError("invalid_json", "metadata JSON could not be parsed");
    throw new MetadataImportError("unavailable", "metadata response could not be read");
  }
}

function readRecord(value: unknown, keys: string[]): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new MetadataImportError("invalid_format", "metadata must be an object");
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some((key) => !keys.includes(key))) throw new MetadataImportError("invalid_format", "metadata contains an unsupported field");
  return record;
}

function readText(record: Record<string, unknown>, key: string, fallback: string): string {
  const value = record[key];
  if (value === undefined) return fallback;
  if (typeof value !== "string") throw new MetadataImportError("invalid_format", "metadata text field is invalid");
  return value.trim() || fallback;
}

function readDimension(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) throw new MetadataImportError("invalid_format", "metadata image dimension is invalid");
  return value;
}
