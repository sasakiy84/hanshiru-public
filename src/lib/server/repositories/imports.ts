// 注釈 import source と import snapshot の保存、取得を扱う repository。
import { createHash } from "node:crypto";
import { error } from "@sveltejs/kit";
import type { Database } from "bun:sqlite";
import { getDatabase } from "$lib/server/db";
import { parseImportedAnnotationDocument, toImportSnapshotPayload } from "$lib/server/import-parsers";
import { assertRecord, readString } from "$lib/server/import-parser/shared";
import { insertImportSourceRow } from "$lib/server/repositories/import-sql";
import { buildImageUrl } from "$lib/server/repositories/settings";
import type { AnnotationBox, AnnotationDocument, AnnotationImportSnapshot, AnnotationImportSource, CurrentUser, ParserType } from "$lib/types/domain";

type ImportSourceRow = { id: string; name: string; parser_type: ParserType; description: string; created_at: string; updated_at: string };
type ImportSnapshotRow = { id: string; import_source_id: string; import_source_name: string; document_page_id: string; source_file_path: string; source_hash: string; payload_json: string; parser_type: ParserType; imported_at: string };

export function listImportSources(db: Database = getDatabase()): AnnotationImportSource[] {
  return db.query<ImportSourceRow, []>("SELECT * FROM annotation_import_sources ORDER BY created_at DESC").all().map(toImportSource);
}

export function retrieveImportSource(importSourceId: string, db: Database = getDatabase()): AnnotationImportSource | null {
  const row = db.query<ImportSourceRow, [string]>("SELECT * FROM annotation_import_sources WHERE id = ?").get(importSourceId);
  return row === null ? null : toImportSource(row);
}

export function createImportSource(input: { name: string; parserType: ParserType; description: string }, user: CurrentUser, db: Database = getDatabase()): void {
  if (user.role !== "admin") throw error(403, { message: "Only admin can create import sources." });
  const now = new Date().toISOString();
  insertImportSourceRow(db, { id: crypto.randomUUID(), name: input.name, parserType: input.parserType, description: input.description, createdByUserId: user.id, createdAt: now, updatedAt: now });
}

export function updateImportSource(input: { id: string; name: string; parserType: ParserType; description: string }, user: CurrentUser, db: Database = getDatabase()): void {
  if (user.role !== "admin") throw error(403, { message: "Only admin can update import sources." });
  if (input.name.trim() === "") throw error(400, { message: "Import source name is required." });
  const result = db.query("UPDATE annotation_import_sources SET name = ?, parser_type = ?, description = ?, updated_at = ? WHERE id = ?").run(input.name, input.parserType, input.description, new Date().toISOString(), input.id);
  if (result.changes === 0) throw error(404, { message: "Import source was not found." });
}

export function persistImportedAnnotationSnapshot(input: { importSourceId: string; documentPageId: string; sourceFilePath: string; rawPayload: unknown; parserType?: ParserType; preserveCategoryIds?: boolean }, user: CurrentUser, db: Database = getDatabase()): AnnotationImportSnapshot {
  if (user.role !== "admin") throw error(403, { message: "Only admin can import annotation snapshots." });
  const source = retrieveImportSource(input.importSourceId, db);
  if (source === null) throw error(404, { message: "Import source was not found." });
  const parserType = input.parserType ?? source.parserType;
  const page = retrievePageForImport(input.documentPageId, db);
  const rawJson = JSON.stringify(input.rawPayload);
  const sourceHash = createHash("sha256").update(rawJson).digest("hex");
  const parsedDocument = parseImportedAnnotationDocument({ parserType, documentFolder: page.folderName, pageFileName: page.fileName, imageUrl: buildImageUrl(page.folderName, page.fileName, db), payload: input.rawPayload });
  const document = input.preserveCategoryIds === true ? parsedDocument : resolveImportedDocumentCategories(parsedDocument, db);
  const payload = toImportSnapshotPayload(document);
  const now = new Date().toISOString();
  const existing = db.query<{ id: string }, [string, string]>("SELECT id FROM annotation_import_snapshots WHERE import_source_id = ? AND document_page_id = ?").get(source.id, input.documentPageId);
  const snapshotId = existing?.id ?? crypto.randomUUID();
  db.query(`INSERT INTO annotation_import_snapshots (id, import_source_id, document_page_id, source_file_path, source_hash, payload_json, parser_type, imported_by_user_id, imported_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(import_source_id, document_page_id) DO UPDATE SET source_file_path = excluded.source_file_path, source_hash = excluded.source_hash, payload_json = excluded.payload_json, parser_type = excluded.parser_type, imported_by_user_id = excluded.imported_by_user_id, imported_at = excluded.imported_at`).run(snapshotId, source.id, input.documentPageId, input.sourceFilePath, sourceHash, JSON.stringify(payload), parserType, user.id, now);
  return retrieveImportSnapshotById(snapshotId, db);
}

export function retrieveImportSnapshotById(snapshotId: string, db: Database = getDatabase()): AnnotationImportSnapshot {
  const row = db.query<ImportSnapshotRow, [string]>(importSnapshotSql("WHERE annotation_import_snapshots.id = ?")).get(snapshotId);
  if (row === null) throw error(404, { message: "Import snapshot was not found." });
  return toImportSnapshot(row, db);
}

export function retrieveImportSnapshotForPage(importSourceId: string, documentPageId: string, db: Database = getDatabase()): AnnotationImportSnapshot | null {
  const row = db.query<ImportSnapshotRow, [string, string]>(importSnapshotSql("WHERE annotation_import_snapshots.import_source_id = ? AND annotation_import_snapshots.document_page_id = ?")).get(importSourceId, documentPageId);
  return row === null ? null : toImportSnapshot(row, db);
}

// import payload の categoryIds は既存 id または表示名で届く。未登録の名前は非選択カテゴリとして作成し、以降の保存で参照できるようにする。
function resolveImportedDocumentCategories(document: AnnotationDocument, db: Database): AnnotationDocument {
  // import 内のカテゴリ参照を既存カテゴリ id に解決し、未知カテゴリは保存できる非選択カテゴリとして登録する。
  const categoryRows = db.query<{ id: string; name: string }, []>("SELECT id, name FROM annotation_categories").all();
  const ids = new Set(categoryRows.map((category: { id: string; name: string }) => category.id));
  const idByName = new Map(categoryRows.map((category: { id: string; name: string }) => [category.name, category.id] as const));
  const now = new Date().toISOString();
  const insertCategory = db.query(`INSERT INTO annotation_categories (id, name, color_main, color_background, color_text, description_markdown, sort_order, is_selectable, created_at, updated_at) VALUES (?, ?, '#64748b', '#f8fafc', '#111827', '', ?, 0, ?, ?)`);
  let sortOrder = db.query<{ value: number }, []>("SELECT COALESCE(MAX(sort_order), 0) AS value FROM annotation_categories").get()?.value ?? 0;

  const boxes = document.boxes.map((box: AnnotationBox): AnnotationBox => {
    const categoryIds = box.categoryIds.map((categoryId: string): string => {
      const importedName = categoryId === "" ? "empty" : categoryId;
      const existingId = ids.has(categoryId) ? categoryId : idByName.get(importedName);
      if (existingId !== undefined) return existingId;

      const newId = categoryId === "" ? "import-empty-category" : categoryId;
      if (ids.has(newId)) {
        idByName.set(importedName, newId);
        return newId;
      }

      sortOrder += 1;
      insertCategory.run(newId, importedName, sortOrder, now, now);
      ids.add(newId);
      idByName.set(importedName, newId);
      return newId;
    });
    return { ...box, categoryIds };
  });

  return { ...document, boxes };
}

function retrievePageForImport(documentPageId: string, db: Database): { folderName: string; fileName: string } {
  const row = db.query<{ folder_name: string; file_name: string }, [string]>(`SELECT documents.folder_name, document_pages.file_name FROM document_pages JOIN documents ON documents.id = document_pages.document_id WHERE document_pages.id = ?`).get(documentPageId);
  if (row === null) throw error(404, { message: "Document page was not found." });
  return { folderName: row.folder_name, fileName: row.file_name };
}

function importSnapshotSql(whereClause: string): string {
  return `SELECT annotation_import_snapshots.*, annotation_import_sources.name AS import_source_name FROM annotation_import_snapshots JOIN annotation_import_sources ON annotation_import_sources.id = annotation_import_snapshots.import_source_id ${whereClause}`;
}

function toImportSource(row: ImportSourceRow): AnnotationImportSource {
  return { id: row.id, name: row.name, parserType: row.parser_type, description: row.description, createdAt: row.created_at, updatedAt: row.updated_at };
}

function toImportSnapshot(row: ImportSnapshotRow, db: Database): AnnotationImportSnapshot {
  // DB JSON も外部入力として parser を通し、旧単数 graph type field を現在の配列形式へ正規化する。
  const payload = assertRecord(JSON.parse(row.payload_json));
  const document = parseImportedAnnotationDocument({
    parserType: "saved_payload",
    documentFolder: readString(payload.documentFolder, ""),
    pageFileName: readString(payload.pageFileName, ""),
    imageUrl: "",
    payload
  });
  return { id: row.id, importSourceId: row.import_source_id, importSourceName: row.import_source_name, documentPageId: row.document_page_id, sourceFilePath: row.source_file_path, sourceHash: row.source_hash, parserType: row.parser_type, importedAt: row.imported_at, document: { ...document, imageUrl: buildImageUrl(document.documentFolder, document.pageFileName, db) } };
}
