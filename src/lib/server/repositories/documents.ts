import { createHash } from "node:crypto";
import { buildMetadataImportChanges } from "../../metadata-import-preview";
// 文書と文書ページの参照、メタデータ取り込みを扱う repository。
import { error } from "@sveltejs/kit";
import type { Database } from "bun:sqlite";
import { MetadataImportError, MetadataImportConflictError } from "../metadata-errors";
import { getDatabase } from "../db";
import { upsertDocumentPageRows, upsertDocumentRow } from "./document-sql";
import type { CurrentUser, DocumentPageRecord, DocumentRecord, MetadataDocumentInput, MetadataImportPreview } from "../../types/domain";

type DocumentRow = { id: string; folder_name: string; title: string; creator: string; repository: string; collection_name: string; document_type: string; thumbnail_file_name: string; page_count: number };
type PageRow = { id: string; document_id: string; file_name: string; page_order: number; width: number | null; height: number | null };


export function listDocuments(db: Database = getDatabase()): DocumentRecord[] {
  return db.query<DocumentRow, []>("SELECT * FROM documents ORDER BY title, folder_name").all().map(toDocumentRecord);
}

export function retrieveDocumentByFolder(folderName: string, db: Database = getDatabase()): DocumentRecord | null {
  const row = db.query<DocumentRow, [string]>("SELECT * FROM documents WHERE folder_name = ?").get(folderName);
  return row === null ? null : toDocumentRecord(row);
}

export function listDocumentPages(documentId: string, db: Database = getDatabase()): DocumentPageRecord[] {
  return db.query<PageRow, [string]>("SELECT * FROM document_pages WHERE document_id = ? ORDER BY page_order, file_name, id").all(documentId).map(toPageRecord);
}

export function retrieveDocumentPageByFolderAndFile(documentFolder: string, pageFileName: string, db: Database = getDatabase()): DocumentPageRecord | null {
  const row = db.query<PageRow, [string, string]>(`SELECT document_pages.* FROM document_pages JOIN documents ON documents.id = document_pages.document_id WHERE documents.folder_name = ? AND document_pages.file_name = ?`).get(documentFolder, pageFileName);
  return row === null ? null : toPageRecord(row);
}

// metadata import は外部一覧の再取り込みを想定し、既存 document/page は更新するが一覧にない page の削除はしない。
export function importMetadataDocuments(documents: MetadataDocumentInput[], user: CurrentUser, db: Database = getDatabase(), expectedFingerprint?: string): { documentCount: number; pageCount: number } {
  if (user.role !== "admin") throw error(403, { message: "Only admin can import metadata." });
  assertUniqueMetadataPaths(documents);
  db.run("BEGIN IMMEDIATE");
  try {
    if (expectedFingerprint !== undefined && buildPreviewFromDatabase(documents, db).fingerprint !== expectedFingerprint) throw new MetadataImportConflictError();
    let pageCount = 0;
    for (const document of documents) {
      const documentId = upsertDocument(document, db);
      upsertDocumentPageRows(db, document.pages.map((page) => ({
        id: crypto.randomUUID(),
        documentId,
        fileName: page.fileName,
        pageOrder: page.pageOrder
      })));
      // 入力にない既存ページも保持するため、件数はDB上の実数へ揃える。
      db.query("UPDATE documents SET page_count = (SELECT COUNT(*) FROM document_pages WHERE document_id = ?) WHERE id = ?").run(documentId, documentId);
      pageCount += document.pages.length;
    }
    db.run("COMMIT");
    return { documentCount: documents.length, pageCount };
  } catch (caught) {
    if (db.inTransaction) db.run("ROLLBACK");
    throw caught;
  }
}

function upsertDocument(document: MetadataDocumentInput, db: Database): string {
  // folder_name を自然 key として document を再利用し、metadata の再取り込みで表示情報を更新する。
  const existing = db.query<{ id: string }, [string]>("SELECT id FROM documents WHERE folder_name = ?").get(document.folderName);
  const documentId = existing?.id ?? crypto.randomUUID();
  upsertDocumentRow(db, {
    id: documentId,
    folderName: document.folderName,
    title: document.title,
    creator: document.creator,
    repository: document.repository,
    collectionName: document.collectionName,
    documentType: document.documentType,
    thumbnailFileName: document.thumbnailFileName,
    pageCount: document.pages.length
  });
  return documentId;
}

function toDocumentRecord(row: DocumentRow): DocumentRecord {
  return { id: row.id, folderName: row.folder_name, title: row.title, creator: row.creator, repository: row.repository, collectionName: row.collection_name, documentType: row.document_type, thumbnailFileName: row.thumbnail_file_name, pageCount: row.page_count };
}

function toPageRecord(row: PageRow): DocumentPageRecord {
  return { id: row.id, documentId: row.document_id, fileName: row.file_name, pageOrder: row.page_order, width: row.width, height: row.height };
}

// 差分確認はread transactionに閉じ、確認後の反映時は同じ差分をwrite transaction内で照合する。
export function previewMetadataImport(documents: MetadataDocumentInput[], user: CurrentUser, db: Database = getDatabase()): MetadataImportPreview {
  if (user.role !== "admin") throw error(403, { message: "Only admin can preview metadata." });
  assertUniqueMetadataPaths(documents);
  db.run("BEGIN");
  try {
    const preview = buildPreviewFromDatabase(documents, db);
    db.run("COMMIT");
    return preview;
  } catch (caught) {
    if (db.inTransaction) db.run("ROLLBACK");
    throw caught;
  }
}
function buildPreviewFromDatabase(documents: MetadataDocumentInput[], db: Database): MetadataImportPreview {
  const existingDocuments = listDocuments(db);
  const existingPages = db.query<PageRow, []>("SELECT * FROM document_pages ORDER BY document_id, file_name, id").all().map(toPageRecord);
  const changes = buildMetadataImportChanges(documents, existingDocuments, existingPages);
  const fingerprint = createHash("sha256").update(JSON.stringify({ changes, documentIds: existingDocuments.map(document => [document.folderName, document.id]), pageIds: existingPages.map(page => [page.documentId, page.fileName, page.id]) })).digest("hex");
  return { ...changes, fingerprint };
}
function assertUniqueMetadataPaths(documents: MetadataDocumentInput[]): void {
  if (new Set(documents.map((document) => document.folderName)).size !== documents.length) throw new MetadataImportError("invalid_format", "metadata contains duplicate document folders", "metadata/all-documents.json");
  for (const document of documents) {
    if (new Set(document.pages.map((page) => page.fileName)).size !== document.pages.length) throw new MetadataImportError("invalid_format", "metadata contains duplicate page file names", `metadata/${document.folderName}/metadata.json`);
  }
}
