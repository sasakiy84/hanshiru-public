/**
 * Playwright E2E専用のdocumentとcurrent annotation stateを作る。
 * 呼び出し元がDBと認証ユーザーを初期化済みであることを前提とする。
 */
import type { Database } from "bun:sqlite";
import { getDatabase } from "../../src/lib/server/db";
import { protectedDocumentImageBaseUrl } from "../../src/lib/server/dataset-files";
import { insertCategoryAliasRow } from "../../src/lib/server/repositories/category-sql";
import {
  upsertDocumentPageRows,
  upsertDocumentRow,
} from "../../src/lib/server/repositories/document-sql";
import { insertGraphTypeRow } from "../../src/lib/server/repositories/graph-type-sql";
import { insertImportSourceRow } from "../../src/lib/server/repositories/import-sql";
import { upsertSettingRow } from "../../src/lib/server/repositories/settings-sql";
import { insertTaskWithPages, type TaskPageInsert } from "../../src/lib/server/repositories/task-sql";
import { promotePageEdges } from "../../src/lib/annotation/relation-conversion";
import { retrieveTaskEditorState, saveTaskPageState } from "../../src/lib/server/repositories/task-state";
import { persistImportedAnnotationSnapshot } from "../../src/lib/server/repositories/imports";
import type { AnnotationDocument } from "../../src/lib/types/domain";
import { savedAnnotationsTestData } from "./annotations";
import { authenticationUserTestData } from "./authentication";
import { categoryAliasTestData } from "./category-aliases";
import { documentTestData } from "./document";
import { groupTypesTestData, relationTypesTestData } from "./graph-types";
import { importSnapshotsTestData, importSourceTestData } from "./imports";

const seededAt = "2026-01-01T00:00:00.000Z";

type SeededDocumentPage = {
  id: string;
  fileName: string;
  pageOrder: number;
};

export async function insertPlaywrightTestData(
  options: { db?: Database } = {},
): Promise<void> {
  const db = options.db ?? getDatabase();

  let taskId = "";
  let taskPages: TaskPageInsert[] = [];
  db.run("BEGIN IMMEDIATE");
  try {
    // 画像URL設定とgraph typeをcurrent stateより先に登録する。
    insertImageSettings(db);
    insertGraphTypes(db);
    insertCategoryAlias(db);

    // 4ページのdocumentと、同じページを参照するannotator taskを作成する。
    const documentId = crypto.randomUUID();
    const documentPages = insertDocumentAndPages(db, documentId);
    insertImportFixtures(db, documentPages);
    taskId = crypto.randomUUID();
    taskPages = insertTaskAndPages(
      db,
      taskId,
      documentId,
      documentPages,
    );
    db.run("COMMIT");
  } catch (caught) {
    if (db.inTransaction) db.run("ROLLBACK");
    throw caught;
  }
  savedAnnotationsTestData.forEach((annotation, index) => {
    const taskPage = taskPages[index];
    if (taskPage === undefined) throw new Error("Playwright fixture has more annotations than document pages.");
    insertCurrentState(db, taskId, taskPage.id, annotation);
  });
}

function insertCategoryAlias(db: Database): void {
  insertCategoryAliasRow(db, {
    id: categoryAliasTestData.id,
    name: categoryAliasTestData.name,
    descriptionMarkdown: categoryAliasTestData.descriptionMarkdown,
    sortOrder: 10,
    isSelectable: true,
    categoryIds: [...categoryAliasTestData.categoryIds],
    createdAt: seededAt,
    updatedAt: seededAt,
  });
}

function insertImportFixtures(
  db: Database,
  documentPages: SeededDocumentPage[],
): void {
  insertImportSourceRow(db, {
    id: importSourceTestData.id,
    name: importSourceTestData.name,
    parserType: importSourceTestData.parserType,
    description: importSourceTestData.description,
    createdByUserId: authenticationUserTestData.id,
    createdAt: seededAt,
    updatedAt: seededAt,
  });
  const importAdmin = {
    ...authenticationUserTestData,
    role: "admin" as const,
  };
  for (const snapshot of importSnapshotsTestData) {
    const documentPage = documentPages[snapshot.pageIndex];
    if (documentPage === undefined) {
      throw new Error("Playwright import fixture page was not found.");
    }
    persistImportedAnnotationSnapshot(
      {
        importSourceId: importSourceTestData.id,
        documentPageId: documentPage.id,
        sourceFilePath: snapshot.sourceFilePath,
        rawPayload: {
          annotations: {
            boxes: snapshot.boxes,
            groups: snapshot.groups,
            edges: snapshot.edges,
          },
          metadata: {
            imageWidth: documentTestData.imageWidth,
            imageHeight: documentTestData.imageHeight,
          },
        },
      },
      importAdmin,
      db,
    );
  }
}

function insertImageSettings(db: Database): void {
  upsertSettingRow(db, {
    key: "image_base_url",
    value: protectedDocumentImageBaseUrl,
    updatedByUserId: authenticationUserTestData.id,
    updatedAt: seededAt,
  });
  upsertSettingRow(db, {
    key: "image_path_template",
    value: "{documentFolder}/{pageFileName}",
    updatedByUserId: authenticationUserTestData.id,
    updatedAt: seededAt,
  });
}

function insertGraphTypes(db: Database): void {
  relationTypesTestData.forEach((relationType) => {
    insertGraphTypeRow(db, "annotation_relation_types", relationType);
  });
  groupTypesTestData.forEach((groupType) => {
    insertGraphTypeRow(db, "annotation_group_types", groupType);
  });
}

function insertDocumentAndPages(
  db: Database,
  documentId: string,
): SeededDocumentPage[] {
  const documentPages = documentTestData.pageFileNames.map(
    (fileName, index) => ({
      id: crypto.randomUUID(),
      fileName,
      pageOrder: index + 1,
    }),
  );
  upsertDocumentRow(db, {
    id: documentId,
    folderName: documentTestData.folderName,
    title: documentTestData.title,
    creator: documentTestData.creator,
    repository: documentTestData.repository,
    collectionName: documentTestData.collectionName,
    documentType: documentTestData.documentType,
    thumbnailFileName: documentTestData.pageFileNames[0],
    pageCount: documentPages.length,
  });
  upsertDocumentPageRows(
    db,
    documentPages.map((documentPage) => ({
      id: documentPage.id,
      documentId,
      fileName: documentPage.fileName,
      pageOrder: documentPage.pageOrder,
      width: documentTestData.imageWidth,
      height: documentTestData.imageHeight,
    })),
  );
  return documentPages;
}

function insertTaskAndPages(
  db: Database,
  taskId: string,
  documentId: string,
  documentPages: SeededDocumentPage[],
): TaskPageInsert[] {
  const taskPages = documentPages.map((documentPage) => ({
    id: crypto.randomUUID(),
    documentPageId: documentPage.id,
    lastSavedAt: null,
    createdAt: seededAt,
  }));
  insertTaskWithPages(db, {
    id: taskId,
    documentId,
    assigneeUserId: authenticationUserTestData.id,
    workflowStatus: "in_progress",
    blockedFromStatus: null,
    dueAt: null,
    note: "Playwright image and annotation graph fixture",
    lastSavedAt: null,
    submittedAt: null,
    reviewedAt: null,
    reviewedByUserId: null,
    createdAt: seededAt,
    updatedAt: seededAt,
    pages: taskPages,
  });
  return taskPages;
}

function insertCurrentState(
  db: Database,
  taskId: string,
  taskPageId: string,
  annotation: AnnotationDocument,
): void {
  const state = retrieveTaskEditorState(taskId, taskPageId, authenticationUserTestData, db);
  saveTaskPageState(taskId, taskPageId, authenticationUserTestData, {
    contractVersion: 2,
    baseStateVersion: state.stateVersion,
    baseScopeFingerprint: state.scopeFingerprint,
    boxes: annotation.boxes,
    groups: annotation.groups,
    relations: promotePageEdges(taskPageId, annotation.edges),
  }, db);
}
