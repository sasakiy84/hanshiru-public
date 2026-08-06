import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, parse, relative, resolve, sep } from "node:path";
import { error, fail } from "@sveltejs/kit";
import { requireAdmin } from "$lib/server/auth";
import { getDatabase } from "$lib/server/db";
import { readFormString, readTrimmedFormString, requiredActionFailure } from "$lib/server/form-actions";
import { listDocuments, persistImportedAnnotationSnapshot, retrieveImportSource, updateImportSource } from "$lib/server/repositories";
import type { Actions, PageServerLoad } from "./$types";
import type { Locale } from "$lib/i18n/locales";
import type { CurrentUser, ParserType } from "$lib/types/domain";

export const load: PageServerLoad = async ({ locals, params }) => {
  requireAdmin(locals.currentUser);
  const source = retrieveImportSource(params.importSourceId);
  if (source === null) throw error(404, { message: locals.messages.invalidRoute });
  const db = getDatabase();
  const summary = db.query<{ snapshotCount: number; documentCount: number; latestImportedAt: string | null }, [string]>(
    `SELECT COUNT(annotation_import_snapshots.id) AS snapshotCount,
       COUNT(DISTINCT document_pages.document_id) AS documentCount,
       MAX(annotation_import_snapshots.imported_at) AS latestImportedAt
     FROM annotation_import_snapshots
     JOIN document_pages ON document_pages.id = annotation_import_snapshots.document_page_id
     WHERE annotation_import_snapshots.import_source_id = ?`
  ).get(source.id) ?? { snapshotCount: 0, documentCount: 0, latestImportedAt: null };
  return { source, summary, documents: listDocuments() };
};

export const actions: Actions = {
  update: async ({ request, locals, params }) => {
    const user = requireAdmin(locals.currentUser);
    const source = retrieveImportSource(params.importSourceId);
    if (source === null) return fail(404, { message: locals.messages.invalidRoute });
    const form = await request.formData();
    const name = readTrimmedFormString(form, "name");
    const description = readFormString(form, "description");
    if (name === "") return requiredActionFailure(locals.messages.required);
    updateImportSource({ id: source.id, name, parserType: source.parserType, description }, user);
    return { ok: true, message: locals.messages.saveSucceeded };
  },
  importDirectory: async ({ request, locals, params }) => {
    const user = requireAdmin(locals.currentUser);
    const source = retrieveImportSource(params.importSourceId);
    if (source === null) return fail(404, { message: locals.messages.invalidRoute });
    const form = await request.formData();
    const parserType = readFormString(form, "parserType");
    const directoryPath = readTrimmedFormString(form, "directoryPath");
    if (!isParserType(parserType) || directoryPath === "") return requiredActionFailure(locals.messages.required);
    try {
      const result = importSnapshotsFromDirectory({ importSourceId: source.id, parserType, directoryPath, user });
      return { ok: true, message: formatImportDirectoryResult(locals.locale, result) };
    } catch {
      return fail(400, { message: locals.messages.invalidImportPayload });
    }
  }
};

type ImportDirectoryResult = { importedCount: number; skippedCount: number; failedCount: number };

type ImportDirectoryInput = {
  importSourceId: string;
  parserType: ParserType;
  directoryPath: string;
  user: CurrentUser;
};

function importSnapshotsFromDirectory(input: ImportDirectoryInput): ImportDirectoryResult {
  // 指定 directory 配下の JSON を page に対応付け、取り込み、対象外、失敗の件数を集計する。
  const rootDirectory = isAbsolute(input.directoryPath) ? input.directoryPath : resolve(process.cwd(), input.directoryPath);
  if (!existsSync(rootDirectory) || !statSync(rootDirectory).isDirectory()) throw new Error("Import directory was not found.");

  const db = getDatabase();
  const jsonFilePaths = listJsonFilePaths(rootDirectory);
  // import directory は documentFolder/pageName.json の相対パスを前提にする。対応ページなしは skipped、読み込みや保存失敗は failed として集計を分ける。
  let importedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  for (const jsonFilePath of jsonFilePaths) {
    const relativePath = relative(rootDirectory, jsonFilePath);
    const pathParts = relativePath.split(sep);
    if (pathParts.length < 2) {
      skippedCount += 1;
      continue;
    }
    const documentFolder = pathParts[0];
    const pageBaseName = parse(jsonFilePath).name;
    const documentPageId = retrieveDocumentPageId(documentFolder, pageBaseName, db);
    if (documentPageId === null) {
      skippedCount += 1;
      continue;
    }
    try {
      persistImportedAnnotationSnapshot({
        importSourceId: input.importSourceId,
        documentPageId,
        sourceFilePath: relativePath,
        rawPayload: JSON.parse(readFileSync(jsonFilePath, "utf8")) as unknown,
        parserType: input.parserType
      }, input.user, db);
      importedCount += 1;
    } catch {
      failedCount += 1;
    }
  }
  return { importedCount, skippedCount, failedCount };
}

function listJsonFilePaths(directoryPath: string): string[] {
  // import directory を再帰的に走査し、処理順が環境に依存しないよう path 順に JSON を返す。
  const filePaths: string[] = [];
  for (const entry of readdirSync(directoryPath)) {
    const entryPath = join(directoryPath, entry);
    const entryStat = statSync(entryPath);
    if (entryStat.isDirectory()) {
      filePaths.push(...listJsonFilePaths(entryPath));
      continue;
    }
    if (entryStat.isFile() && entry.endsWith(".json")) filePaths.push(entryPath);
  }
  return filePaths.sort((left: string, right: string) => left.localeCompare(right));
}

function retrieveDocumentPageId(documentFolder: string, pageBaseName: string, db: ReturnType<typeof getDatabase>): string | null {
  // documentFolder と拡張子なし page 名から既存 document_page を探し、複数候補は file_name 順で安定化する。
  const row = db.query<{ id: string }, [string, string]>(
    `SELECT document_pages.id
     FROM document_pages
     JOIN documents ON documents.id = document_pages.document_id
     WHERE documents.folder_name = ? AND document_pages.file_name LIKE ?
     ORDER BY document_pages.file_name
     LIMIT 1`
  ).get(documentFolder, `${pageBaseName}.%`);
  return row?.id ?? null;
}

function isParserType(value: string): value is ParserType {
  return value === "azure_layout" || value === "box_json" || value === "saved_payload";
}

function formatImportDirectoryResult(locale: Locale, result: ImportDirectoryResult): string {
  if (locale === "en") return `Imported ${result.importedCount}, skipped ${result.skippedCount}, failed ${result.failedCount}.`;
  return `${result.importedCount}件を取り込み、${result.skippedCount}件を対象外、${result.failedCount}件が失敗しました。`;
}
