import type { Database } from "bun:sqlite";
import type { ParserType } from "../../types/domain";

export type ImportSourceRowInsert = {
  id: string;
  name: string;
  parserType: ParserType;
  description: string;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
};

export function insertImportSourceRow(
  db: Database,
  input: ImportSourceRowInsert,
): void {
  db.query(
    `INSERT INTO annotation_import_sources
      (id, name, parser_type, description, created_by_user_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    input.id,
    input.name,
    input.parserType,
    input.description,
    input.createdByUserId,
    input.createdAt,
    input.updatedAt,
  );
}
