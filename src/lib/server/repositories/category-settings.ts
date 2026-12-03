import { createHash } from "node:crypto";
import type { Database } from "bun:sqlite";
import { error } from "@sveltejs/kit";
import { getDatabase } from "$lib/server/db";
import {
  createCategorySettingsDraft,
  parseCategorySettingsSaveRequest,
} from "$lib/category-settings";
import type { CurrentUser } from "$lib/types/domain";
import { listCategories, listCategoryAliases } from "./categories";

export class CategorySettingsError extends Error {
  constructor(public readonly code: "invalid" | "duplicate" | "conflict") {
    super(code);
  }
}

export function retrieveCategorySettings(db: Database = getDatabase()): {
  categories: ReturnType<typeof listCategories>;
  aliases: ReturnType<typeof listCategoryAliases>;
  fingerprint: string;
} {
  const categories = listCategories(db);
  const aliases = listCategoryAliases(db);
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(createCategorySettingsDraft(categories, aliases)))
    .digest("hex");
  return { categories, aliases, fingerprint };
}

export function saveCategorySettings(
  value: unknown,
  user: CurrentUser,
  db: Database = getDatabase(),
): void {
  if (user.role !== "admin")
    throw error(403, { message: "Only admin can update category settings." });
  const input = parseCategorySettingsSaveRequest(value);
  if (input === null) throw new CategorySettingsError("invalid");
  db.run("BEGIN IMMEDIATE");
  try {
    const current = retrieveCategorySettings(db);
    if (input.baseFingerprint !== current.fingerprint)
      throw new CategorySettingsError("conflict");
    assertCompleteSettings(input.categories, current.categories);
    assertCompleteSettings(input.aliases, current.aliases);
    const categoryIds = new Set(
      current.categories.map((category) => category.id),
    );
    for (const alias of input.aliases) {
      if (
        new Set(alias.categoryIds).size !== alias.categoryIds.length ||
        alias.categoryIds.some((id) => !categoryIds.has(id))
      )
        throw new CategorySettingsError("invalid");
    }
    // 最終状態で名前が重複しなければ、カテゴリ同士の名前の交換も同じ保存で許可する。
    stageChangedNames(
      "annotation_categories",
      input.categories,
      current.categories,
      db,
    );
    stageChangedNames(
      "annotation_category_aliases",
      input.aliases,
      current.aliases,
      db,
    );
    const now = new Date().toISOString();
    const updateCategory = db.query(
      `UPDATE annotation_categories SET name = ?, color_main = ?, description_markdown = ?, sort_order = ?, is_selectable = ?, updated_at = ? WHERE id = ?`,
    );
    input.categories.forEach((category, index) =>
      updateCategory.run(
        category.name,
        category.colorMain,
        category.descriptionMarkdown,
        index,
        category.isSelectable ? 1 : 0,
        now,
        category.id,
      ),
    );
    const updateAlias = db.query(
      `UPDATE annotation_category_aliases SET name = ?, description_markdown = ?, sort_order = ?, is_selectable = ?, updated_at = ? WHERE id = ?`,
    );
    const deleteMembers = db.query(
      "DELETE FROM annotation_category_alias_members WHERE alias_id = ?",
    );
    const insertMember = db.query(
      "INSERT INTO annotation_category_alias_members (alias_id, category_id, member_order) VALUES (?, ?, ?)",
    );
    input.aliases.forEach((alias, index) => {
      updateAlias.run(
        alias.name,
        alias.descriptionMarkdown,
        index,
        alias.isSelectable ? 1 : 0,
        now,
        alias.id,
      );
      deleteMembers.run(alias.id);
      alias.categoryIds.forEach((id, memberOrder) =>
        insertMember.run(alias.id, id, memberOrder),
      );
    });
    db.run("COMMIT");
  } catch (caught) {
    if (db.inTransaction) db.run("ROLLBACK");
    throw caught;
  }
}

function assertCompleteSettings(
  rows: Array<{ id: string; name: string }>,
  current: Array<{ id: string }>,
): void {
  const ids = new Set(rows.map((row) => row.id));
  if (
    rows.length !== current.length ||
    ids.size !== rows.length ||
    current.some((row) => !ids.has(row.id))
  )
    throw new CategorySettingsError("invalid");
  if (new Set(rows.map((row) => row.name)).size !== rows.length)
    throw new CategorySettingsError("duplicate");
}

function stageChangedNames(
  table: "annotation_categories" | "annotation_category_aliases",
  rows: Array<{ id: string; name: string }>,
  current: Array<{ id: string; name: string }>,
  db: Database,
): void {
  const originalNames = new Map(current.map((row) => [row.id, row.name]));
  const temporaryPrefix = `__category_settings_${crypto.randomUUID()}_`;
  const update = db.query(`UPDATE ${table} SET name = ? WHERE id = ?`);
  for (const row of rows) {
    if (row.name !== originalNames.get(row.id))
      update.run(`${temporaryPrefix}${row.id}`, row.id);
  }
}
