import { readFile } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { isSafeDatasetPathSegment } from "$lib/server/dataset-files";
import type { MetadataDocumentInput } from "$lib/server/repositories";

type DocumentListEntry = {
  folderName: string;
  title: string;
  creator: string;
  repository: string;
  collectionName: string;
  documentType: string;
  thumbnailFileName: string;
};

export function parseMetadataDocumentFromPayload(documentFolder: string, listEntry: Partial<DocumentListEntry>, payload: unknown): MetadataDocumentInput {
  // metadata API の単一 document payload を検証し、page 一覧も内部形式に変換する。
  const record = asRecord(payload);
  const pagesValue = Array.isArray(record.pages) ? record.pages : Array.isArray(record.files) ? record.files : [];
  const pages = pagesValue.map((page: unknown, index: number) => parsePage(page, index + 1));
  const folderName = readString(record.folderName) ?? readString(record.folder_name) ?? documentFolder;
  return {
    folderName,
    title: readString(record.title) ?? listEntry.title ?? folderName,
    creator: readString(record.creator) ?? listEntry.creator ?? "",
    repository: readString(record.repository) ?? listEntry.repository ?? "",
    collectionName: readString(record.collectionName) ?? readString(record.collection_name) ?? listEntry.collectionName ?? "",
    documentType: readString(record.documentType) ?? readString(record.document_type) ?? listEntry.documentType ?? "",
    thumbnailFileName: readString(record.thumbnailFileName) ?? readString(record.thumbnail_file_name) ?? listEntry.thumbnailFileName ?? pages[0]?.fileName ?? "",
    pages
  };
}

export function parseDocumentListPayload(payload: unknown): DocumentListEntry[] {
  // API payload が配列か documents field のどちらでも読めるようにして、空や不正値を拒否する。
  const record = asRecord(payload);
  const documentsValue = Array.isArray(record.documents) ? record.documents : Array.isArray(payload) ? payload : [];
  return documentsValue.map((value: unknown) => {
    const document = asRecord(value);
    const folderName = readString(document.folderName) ?? readString(document.folder_name) ?? readString(document.documentFolder) ?? "";
    return {
      folderName,
      title: readString(document.title) ?? folderName,
      creator: readString(document.creator) ?? "",
      repository: readString(document.repository) ?? "",
      collectionName: readString(document.collectionName) ?? readString(document.collection_name) ?? "",
      documentType: readString(document.documentType) ?? readString(document.document_type) ?? "",
      thumbnailFileName: readString(document.thumbnailFileName) ?? readString(document.thumbnail_file_name) ?? ""
    };
  }).filter((document: DocumentListEntry) => document.folderName !== "");
}

export async function loadMetadataDocuments(metadataSource: string): Promise<MetadataDocumentInput[]> {
  // HTTP endpointとprivate dataset directoryを同じvalidation経路で読み、static公開をmetadata importの前提にしない。
  const source = createMetadataSource(metadataSource);
  const listPayload = await source.read("all-documents.json");
  const documents = parseDocumentListPayload(listPayload);
  const imported: MetadataDocumentInput[] = [];
  for (const document of documents) {
    if (!isSafeDatasetPathSegment(document.folderName)) {
      throw new Error("metadata document folder is invalid");
    }
    const metadataPayload = await source.read(document.folderName, "metadata.json");
    imported.push(parseMetadataDocumentFromPayload(document.folderName, document, metadataPayload));
  }
  return imported;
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
        throw new Error("metadata path is invalid");
      }
      const payload = await readFile(resolve(metadataRoot, ...pathSegments), "utf8");
      return JSON.parse(payload) as unknown;
    },
  };
}

function parsePage(value: unknown, fallbackOrder: number): MetadataDocumentInput["pages"][number] {
  // page payload から file name、順序、画像サイズを読み、pageOrder がない場合は配列順を使う。
  const page = asRecord(value);
  const fileName = readString(page.fileName) ?? readString(page.file_name) ?? readString(page.name) ?? readString(page.path) ?? `${fallbackOrder}`;
  return {
    fileName,
    pageOrder: readInteger(page.pageOrder) ?? readInteger(page.page_order) ?? readInteger(page.order) ?? fallbackOrder,
    width: readInteger(page.width),
    height: readInteger(page.height)
  };
}

async function fetchJson(url: string): Promise<unknown> {
  // fetch 実装を差し替え可能にし、HTTP status と JSON parse の失敗を同じ境界で検出する。
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`metadata fetch failed: ${url} ${response.status}`);
  }
  return response.json() as Promise<unknown>;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
}

function readString(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function readInteger(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) ? value : null;
}
