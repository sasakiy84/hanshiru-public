// アノテーションルート直下から候補元を検出し、候補本文はページごとに共有JSONから読む。
import { error } from "@sveltejs/kit";
import type { Database } from "bun:sqlite";
import { getDatabase } from "../db";
import {
  readAnnotationCandidateFile,
  listAnnotationSourceDirectories,
  hasAnnotationCandidateFile,
} from "../annotation-candidate-files";
import { isSafeDatasetPathSegment } from "../dataset-files";
import { buildImageUrl, retrieveSetting } from "./settings";
import type {
  AnnotationImportCandidate,
  AnnotationImportSource,
} from "../../types/domain";

export function listImportSources(db: Database = getDatabase()): AnnotationImportSource[] {
  const root = retrieveSetting("annotation_root_directory", "", db).trim();
  return root === "" ? [] : listAnnotationSourceDirectories(root);
}

export function listImportSourcesForPage(documentPageId: string, db: Database = getDatabase()): AnnotationImportSource[] {
  const page = db.query<{ documentFolder: string; pageFileName: string }, [string]>(
    "SELECT documents.folder_name AS documentFolder, document_pages.file_name AS pageFileName FROM document_pages JOIN documents ON documents.id = document_pages.document_id WHERE document_pages.id = ?",
  ).get(documentPageId);
  if (page === null) return [];
  return listImportSources(db).filter((source) => hasAnnotationCandidateFile({
    directoryPath: source.directoryPath,
    documentFolder: page.documentFolder,
    pageFileName: page.pageFileName,
  }));
}

export function retrieveImportSource(importSourceId: string, db: Database = getDatabase()): AnnotationImportSource | null {
  if (!isSafeDatasetPathSegment(importSourceId)) return null;
  return listImportSources(db).find((source) => source.id === importSourceId) ?? null;
}

export function readImportCandidateForPage(
  importSourceId: string,
  documentPageId: string,
  db: Database = getDatabase(),
): AnnotationImportCandidate | null {
  const source = retrieveImportSource(importSourceId, db);
  if (source === null) return null;
  const page = db
    .query<
      {
        folder_name: string;
        file_name: string;
        width: number | null;
        height: number | null;
      },
      [string]
    >(`SELECT documents.folder_name, document_pages.file_name, document_pages.width, document_pages.height FROM document_pages JOIN documents ON documents.id = document_pages.document_id WHERE document_pages.id = ?`)
    .get(documentPageId);
  if (page === null)
    throw error(404, { message: "Document page was not found." });
  const document = readAnnotationCandidateFile({
    directoryPath: source.directoryPath,
    documentFolder: page.folder_name,
    pageFileName: page.file_name,
    imageUrl: buildImageUrl(page.folder_name, page.file_name, db),
  });
  if (document === null) return null;
  const rows = db
    .query<
      { id: string; name: string },
      []
    >("SELECT id, name FROM annotation_categories")
    .all();
  const ids = new Set(rows.map((row) => row.id));
  const idByName = new Map(rows.map((row) => [row.name, row.id]));
  // 未知ラベルも表示する。永続化できるカテゴリかどうかは通常の保存境界で検証する。
  const boxes = document.boxes.map((box) => ({
    ...box,
    categoryIds: box.categoryIds.map((id) =>
      ids.has(id)
        ? id
        : (idByName.get(id) ?? id),
    ),
  }));
  return {
    importSourceId,
    documentPageId,
    document: {
      ...document,
      imageWidth: document.imageWidth ?? page.width,
      imageHeight: document.imageHeight ?? page.height,
      boxes,
    },
  };
}
