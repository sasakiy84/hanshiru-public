// document と page の SQLite 保存形式だけを扱う。ID生成と transaction は呼び出し側が担う。
import type { Database } from "bun:sqlite";

export type DocumentRowUpsert = {
  id: string;
  folderName: string;
  title: string;
  creator: string;
  repository: string;
  collectionName: string;
  documentType: string;
  thumbnailFileName: string;
  pageCount: number;
};

export type DocumentPageRowUpsert = {
  id: string;
  documentId: string;
  fileName: string;
  pageOrder: number;
  width: number | null;
  height: number | null;
};

export function upsertDocumentRow(
  db: Database,
  input: DocumentRowUpsert,
): void {
  db.query(
    `INSERT INTO documents
       (id, folder_name, title, creator, repository, collection_name, document_type, thumbnail_file_name, page_count)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(folder_name) DO UPDATE SET
       title = excluded.title,
       creator = excluded.creator,
       repository = excluded.repository,
       collection_name = excluded.collection_name,
       document_type = excluded.document_type,
       thumbnail_file_name = excluded.thumbnail_file_name,
       page_count = excluded.page_count`,
  ).run(
    input.id,
    input.folderName,
    input.title,
    input.creator,
    input.repository,
    input.collectionName,
    input.documentType,
    input.thumbnailFileName,
    input.pageCount,
  );
}

export function upsertDocumentPageRows(
  db: Database,
  pages: DocumentPageRowUpsert[],
): void {
  const upsertPage = db.query(
    `INSERT INTO document_pages (id, document_id, file_name, page_order, width, height)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(document_id, file_name) DO UPDATE SET
       page_order = excluded.page_order,
       width = excluded.width,
       height = excluded.height`,
  );
  pages.forEach((page) => {
    upsertPage.run(
      page.id,
      page.documentId,
      page.fileName,
      page.pageOrder,
      page.width,
      page.height,
    );
  });
}
