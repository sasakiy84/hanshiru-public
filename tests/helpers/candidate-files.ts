import { mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import type { Database } from "bun:sqlite";
import { getDatabasePath } from "../../src/lib/server/db";

export function writeCandidateFixture(
  input: {
    importSourceId: string;
    documentPageId: string;
    rawPayload: unknown;
  },
  db: Database,
): string {
  const annotationRoot = join(dirname(getDatabasePath()), "candidates");
  const root = join(annotationRoot, input.importSourceId);
  const page = db
    .query<
      { folder: string; file: string },
      [string]
    >("SELECT documents.folder_name AS folder, document_pages.file_name AS file FROM document_pages JOIN documents ON documents.id = document_pages.document_id WHERE document_pages.id = ?")
    .get(input.documentPageId);
  if (page === null) throw new Error("Fixture page was not found");
  const directory = join(root, page.folder);
  mkdirSync(directory, { recursive: true });
  const path = join(
    directory,
    `${basename(page.file, extname(page.file))}.json`,
  );
  writeFileSync(path, JSON.stringify(input.rawPayload));
  db.query(
    "INSERT INTO app_settings (key,value,updated_by_user_id,updated_at) VALUES ('annotation_root_directory',?,(SELECT id FROM users LIMIT 1),CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
  ).run(annotationRoot);
  return path;
}
