// relation/group type の SQLite 保存形式だけを扱う。認可、ID、sort order、時刻は呼び出し側が担う。
import type { Database } from "bun:sqlite";

export type GraphTypeTable =
  | "annotation_relation_types"
  | "annotation_group_types";

export type GraphTypeRowInsert = {
  id: string;
  name: string;
  descriptionMarkdown: string;
  colorMain: string;
  sortOrder: number;
  isSelectable: boolean;
  createdAt: string;
  updatedAt: string;
};

export function insertGraphTypeRow(
  db: Database,
  tableName: GraphTypeTable,
  input: GraphTypeRowInsert,
): void {
  db.query(
    `INSERT INTO ${tableName}
       (id, name, description_markdown, color_main, sort_order, is_selectable, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    input.id,
    input.name,
    input.descriptionMarkdown,
    input.colorMain,
    input.sortOrder,
    input.isSelectable ? 1 : 0,
    input.createdAt,
    input.updatedAt,
  );
}
