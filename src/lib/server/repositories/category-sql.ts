import type { Database } from "bun:sqlite";

export type CategoryAliasRowInsert = {
  id: string;
  name: string;
  descriptionMarkdown: string;
  sortOrder: number;
  isSelectable: boolean;
  categoryIds: string[];
  createdAt: string;
  updatedAt: string;
};

export function insertCategoryAliasRow(
  db: Database,
  input: CategoryAliasRowInsert,
): void {
  db.query(
    `INSERT INTO annotation_category_aliases (id, name, description_markdown, sort_order, is_selectable, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    input.id,
    input.name,
    input.descriptionMarkdown,
    input.sortOrder,
    input.isSelectable ? 1 : 0,
    input.createdAt,
    input.updatedAt,
  );
  const insertMember = db.query(
    `INSERT INTO annotation_category_alias_members (alias_id, category_id, member_order) VALUES (?, ?, ?)`,
  );
  input.categoryIds.forEach((categoryId, index) =>
    insertMember.run(input.id, categoryId, index),
  );
}
