// 注釈カテゴリ、関連種別、グループ種別、カテゴリ別名の管理を扱う repository。
import { error } from "@sveltejs/kit";
import type { Database } from "bun:sqlite";
import { getDatabase } from "$lib/server/db";
import { insertCategoryAliasRow } from "$lib/server/repositories/category-sql";
import { insertGraphTypeRow, type GraphTypeTable } from "$lib/server/repositories/graph-type-sql";
import type { AnnotationCategory, AnnotationCategoryAlias, AnnotationGroupType, AnnotationRelationType, CurrentUser, GraphTypeColorDefaults, GraphTypeCompositeColor } from "$lib/types/domain";

type SqliteBoolean = 0 | 1;
type CategoryRow = { id: string; name: string; color_main: string; color_background: string; color_text: string; description_markdown: string; sort_order: number; is_selectable: SqliteBoolean };
type GraphTypeRow = { id: string; name: string; description_markdown: string; color_main: string; sort_order: number; is_selectable: SqliteBoolean };
type GraphTypeColorDefaultsRow = { untyped_color_main: string; unmatched_composite_color_main: string };
type GraphTypeCompositeColorRow = { id: string; color_main: string; sort_order: number; type_ids: string | null };
type AliasRow = { id: string; name: string; description_markdown: string; sort_order: number; is_selectable: SqliteBoolean; category_ids: string | null };

export function listCategories(db: Database = getDatabase()): AnnotationCategory[] {
  return db.query<CategoryRow, []>("SELECT * FROM annotation_categories ORDER BY sort_order, name").all().map(toCategory);
}

export function listRelationTypes(db: Database = getDatabase()): AnnotationRelationType[] {
  return db.query<GraphTypeRow, []>("SELECT * FROM annotation_relation_types ORDER BY sort_order, name").all().map(toRelationType);
}

export function listGroupTypes(db: Database = getDatabase()): AnnotationGroupType[] {
  return db.query<GraphTypeRow, []>("SELECT * FROM annotation_group_types ORDER BY sort_order, name").all().map(toGroupType);
}

export function retrieveRelationTypeColorDefaults(db: Database = getDatabase()): GraphTypeColorDefaults {
  return retrieveGraphTypeColorDefaults("relation", db);
}

export function retrieveGroupTypeColorDefaults(db: Database = getDatabase()): GraphTypeColorDefaults {
  return retrieveGraphTypeColorDefaults("group", db);
}

export function listRelationTypeCompositeColors(db: Database = getDatabase()): GraphTypeCompositeColor[] {
  return listGraphTypeCompositeColors("relation", db);
}

export function listGroupTypeCompositeColors(db: Database = getDatabase()): GraphTypeCompositeColor[] {
  return listGraphTypeCompositeColors("group", db);
}

export function createCategory(input: { name: string; colorMain: string; descriptionMarkdown: string }, user: CurrentUser, db: Database = getDatabase()): void {
  if (user.role !== "admin") throw error(403, { message: "Only admin can create categories." });
  const now = new Date().toISOString();
  const sortOrder = db.query<{ value: number }, []>("SELECT COALESCE(MAX(sort_order), 0) + 10 AS value FROM annotation_categories").get()?.value ?? 10;
  db.query(`INSERT INTO annotation_categories (id, name, color_main, color_background, color_text, description_markdown, sort_order, is_selectable, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`).run(crypto.randomUUID(), input.name, input.colorMain, "#ffffff", "#111827", input.descriptionMarkdown, sortOrder, now, now);
}

export type UpdateCategoryInput = {
  id: string;
  name: string;
  colorMain: string;
  descriptionMarkdown: string;
  sortOrder: number;
  isSelectable: boolean;
};

export function updateCategory(input: UpdateCategoryInput, user: CurrentUser, db: Database = getDatabase()): void {
  if (user.role !== "admin") throw error(403, { message: "Only admin can update categories." });
  if (input.name.trim() === "") throw error(400, { message: "Category name is required." });
  const result = db.query(
    `UPDATE annotation_categories
     SET name = ?, color_main = ?, description_markdown = ?, sort_order = ?, is_selectable = ?, updated_at = ?
     WHERE id = ?`
  ).run(input.name, input.colorMain, input.descriptionMarkdown, input.sortOrder, input.isSelectable ? 1 : 0, new Date().toISOString(), input.id);
  if (result.changes === 0) throw error(404, { message: "Category was not found." });
}

export type UpdateGraphTypeInput = {
  id: string;
  name: string;
  colorMain: string;
  descriptionMarkdown: string;
  sortOrder: number;
  isSelectable: boolean;
};

export function createRelationType(input: { name: string; colorMain: string; descriptionMarkdown: string }, user: CurrentUser, db: Database = getDatabase()): void {
  createGraphType("annotation_relation_types", input, user, db);
}

export function updateRelationType(input: UpdateGraphTypeInput, user: CurrentUser, db: Database = getDatabase()): void {
  updateGraphType("annotation_relation_types", input, user, db);
}

export function createGroupType(input: { name: string; colorMain: string; descriptionMarkdown: string }, user: CurrentUser, db: Database = getDatabase()): void {
  createGraphType("annotation_group_types", input, user, db);
}

export function updateGroupType(input: UpdateGraphTypeInput, user: CurrentUser, db: Database = getDatabase()): void {
  updateGraphType("annotation_group_types", input, user, db);
}

export function updateRelationTypeColorDefaults(input: GraphTypeColorDefaults, user: CurrentUser, db: Database = getDatabase()): void {
  updateGraphTypeColorDefaults("relation", input, user, db);
}

export function updateGroupTypeColorDefaults(input: GraphTypeColorDefaults, user: CurrentUser, db: Database = getDatabase()): void {
  updateGraphTypeColorDefaults("group", input, user, db);
}

export function createRelationTypeCompositeColor(input: { typeIds: string[]; colorMain: string }, user: CurrentUser, db: Database = getDatabase()): void {
  createGraphTypeCompositeColor("relation", input, user, db);
}

export function createGroupTypeCompositeColor(input: { typeIds: string[]; colorMain: string }, user: CurrentUser, db: Database = getDatabase()): void {
  createGraphTypeCompositeColor("group", input, user, db);
}

export function updateRelationTypeCompositeColor(input: { id: string; typeIds: string[]; colorMain: string; sortOrder: number }, user: CurrentUser, db: Database = getDatabase()): void {
  updateGraphTypeCompositeColor("relation", input, user, db);
}

export function updateGroupTypeCompositeColor(input: { id: string; typeIds: string[]; colorMain: string; sortOrder: number }, user: CurrentUser, db: Database = getDatabase()): void {
  updateGraphTypeCompositeColor("group", input, user, db);
}

export function listCategoryAliases(db: Database = getDatabase()): AnnotationCategoryAlias[] {
  return db.query<AliasRow, []>(`SELECT annotation_category_aliases.*, GROUP_CONCAT(annotation_category_alias_members.category_id, '|') AS category_ids FROM annotation_category_aliases LEFT JOIN annotation_category_alias_members ON annotation_category_alias_members.alias_id = annotation_category_aliases.id GROUP BY annotation_category_aliases.id ORDER BY annotation_category_aliases.sort_order, annotation_category_aliases.name`).all().map(toCategoryAlias);
}

export function createCategoryAlias(input: { name: string; descriptionMarkdown: string; categoryIds: string[] }, user: CurrentUser, db: Database = getDatabase()): void {
  if (user.role !== "admin") throw error(403, { message: "Only admin can create category aliases." });
  const categoryIds = [...new Set(input.categoryIds)].filter((categoryId: string) => categoryId !== "");
  if (categoryIds.length === 0) throw error(400, { message: "At least one category is required." });
  const now = new Date().toISOString();
  const aliasId = crypto.randomUUID();
  const sortOrder = db.query<{ value: number }, []>("SELECT COALESCE(MAX(sort_order), 0) + 10 AS value FROM annotation_category_aliases").get()?.value ?? 10;
  db.run("BEGIN IMMEDIATE");
  try {
    insertCategoryAliasRow(db, { id: aliasId, name: input.name, descriptionMarkdown: input.descriptionMarkdown, sortOrder, isSelectable: true, categoryIds, createdAt: now, updatedAt: now });
    db.run("COMMIT");
  } catch (caught) {
    if (db.inTransaction) db.run("ROLLBACK");
    throw caught;
  }
}

export type UpdateCategoryAliasInput = {
  id: string;
  name: string;
  descriptionMarkdown: string;
  categoryIds: string[];
  sortOrder: number;
  isSelectable: boolean;
};

export function updateCategoryAlias(input: UpdateCategoryAliasInput, user: CurrentUser, db: Database = getDatabase()): void {
  if (user.role !== "admin") throw error(403, { message: "Only admin can update category aliases." });
  const categoryIds = [...new Set(input.categoryIds)].filter((categoryId: string) => categoryId !== "");
  if (input.name.trim() === "" || categoryIds.length === 0) throw error(400, { message: "Alias name and categories are required." });
  const now = new Date().toISOString();
  db.run("BEGIN IMMEDIATE");
  try {
    const result = db.query(
      `UPDATE annotation_category_aliases
       SET name = ?, description_markdown = ?, sort_order = ?, is_selectable = ?, updated_at = ?
       WHERE id = ?`
    ).run(input.name, input.descriptionMarkdown, input.sortOrder, input.isSelectable ? 1 : 0, now, input.id);
    if (result.changes === 0) {
      db.run("ROLLBACK");
      throw error(404, { message: "Category alias was not found." });
    }
    db.query("DELETE FROM annotation_category_alias_members WHERE alias_id = ?").run(input.id);
    const insertMember = db.query(`INSERT INTO annotation_category_alias_members (alias_id, category_id, member_order) VALUES (?, ?, ?)`);
    categoryIds.forEach((categoryId: string, index: number) => insertMember.run(input.id, categoryId, index));
    db.run("COMMIT");
  } catch (caught) {
    if (db.inTransaction) db.run("ROLLBACK");
    throw caught;
  }
}

function createGraphType(tableName: GraphTypeTable, input: { name: string; colorMain: string; descriptionMarkdown: string }, user: CurrentUser, db: Database): void {
  if (user.role !== "admin") throw error(403, { message: "Only admin can create graph types." });
  if (input.name.trim() === "") throw error(400, { message: "Graph type name is required." });
  const now = new Date().toISOString();
  const sortOrder = db.query<{ value: number }, []>(`SELECT COALESCE(MAX(sort_order), 0) + 10 AS value FROM ${tableName}`).get()?.value ?? 10;
  insertGraphTypeRow(db, tableName, {
    id: crypto.randomUUID(),
    name: input.name,
    descriptionMarkdown: input.descriptionMarkdown,
    colorMain: input.colorMain,
    sortOrder,
    isSelectable: true,
    createdAt: now,
    updatedAt: now
  });
}

function updateGraphType(tableName: "annotation_relation_types" | "annotation_group_types", input: UpdateGraphTypeInput, user: CurrentUser, db: Database): void {
  // relation/group type の共通更新処理として、対象 table だけを受け取り同じ検証と timestamp 更新を行う。
  if (user.role !== "admin") throw error(403, { message: "Only admin can update graph types." });
  if (input.name.trim() === "") throw error(400, { message: "Graph type name is required." });
  const result = db.query(`UPDATE ${tableName} SET name = ?, description_markdown = ?, color_main = ?, sort_order = ?, is_selectable = ?, updated_at = ? WHERE id = ?`).run(input.name, input.descriptionMarkdown, input.colorMain, input.sortOrder, input.isSelectable ? 1 : 0, new Date().toISOString(), input.id);
  if (result.changes === 0) throw error(404, { message: "Graph type was not found." });
}

function retrieveGraphTypeColorDefaults(graphKind: "relation" | "group", db: Database): GraphTypeColorDefaults {
  const row = db.query<GraphTypeColorDefaultsRow, [string]>("SELECT untyped_color_main, unmatched_composite_color_main FROM annotation_graph_type_color_defaults WHERE graph_kind = ?").get(graphKind);
  return {
    untypedColorMain: row?.untyped_color_main ?? "#64748b",
    unmatchedCompositeColorMain: row?.unmatched_composite_color_main ?? "#475569"
  };
}

function updateGraphTypeColorDefaults(graphKind: "relation" | "group", input: GraphTypeColorDefaults, user: CurrentUser, db: Database): void {
  if (user.role !== "admin") throw error(403, { message: "Only admin can update graph type colors." });
  db.query(`UPDATE annotation_graph_type_color_defaults SET untyped_color_main = ?, unmatched_composite_color_main = ?, updated_at = ? WHERE graph_kind = ?`).run(input.untypedColorMain, input.unmatchedCompositeColorMain, new Date().toISOString(), graphKind);
}

function listGraphTypeCompositeColors(graphKind: "relation" | "group", db: Database): GraphTypeCompositeColor[] {
  const tableName = graphKind === "relation" ? "annotation_relation_type_composite_colors" : "annotation_group_type_composite_colors";
  const memberTableName = graphKind === "relation" ? "annotation_relation_type_composite_color_members" : "annotation_group_type_composite_color_members";
  const typeColumnName = graphKind === "relation" ? "relation_type_id" : "group_type_id";
  return db.query<GraphTypeCompositeColorRow, []>(
    `SELECT ${tableName}.id, ${tableName}.color_main, ${tableName}.sort_order, GROUP_CONCAT(${memberTableName}.${typeColumnName}, '|') AS type_ids
     FROM ${tableName}
     LEFT JOIN ${memberTableName} ON ${memberTableName}.composite_color_id = ${tableName}.id
     GROUP BY ${tableName}.id
     ORDER BY ${tableName}.sort_order`
  ).all().map((row: GraphTypeCompositeColorRow): GraphTypeCompositeColor => ({
    id: row.id,
    typeIds: readAliasCategoryIds(row.type_ids),
    colorMain: row.color_main,
    sortOrder: row.sort_order
  }));
}

function createGraphTypeCompositeColor(graphKind: "relation" | "group", input: { typeIds: string[]; colorMain: string }, user: CurrentUser, db: Database): void {
  if (user.role !== "admin") throw error(403, { message: "Only admin can create graph type composite colors." });
  const typeIds = normalizeGraphTypeIdsForSettings(input.typeIds, graphKind, db);
  if (typeIds.length < 2) throw error(400, { message: "At least two graph types are required." });
  const tableName = graphKind === "relation" ? "annotation_relation_type_composite_colors" : "annotation_group_type_composite_colors";
  const memberTableName = graphKind === "relation" ? "annotation_relation_type_composite_color_members" : "annotation_group_type_composite_color_members";
  const typeColumnName = graphKind === "relation" ? "relation_type_id" : "group_type_id";
  const now = new Date().toISOString();
  const compositeId = crypto.randomUUID();
  const sortOrder = db.query<{ value: number }, []>(`SELECT COALESCE(MAX(sort_order), 0) + 10 AS value FROM ${tableName}`).get()?.value ?? 10;
  db.run("BEGIN IMMEDIATE");
  try {
    db.query(`INSERT INTO ${tableName} (id, type_key, color_main, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`).run(compositeId, typeIds.join("|"), input.colorMain, sortOrder, now, now);
    const insertMember = db.query(`INSERT INTO ${memberTableName} (composite_color_id, ${typeColumnName}, member_order) VALUES (?, ?, ?)`);
    typeIds.forEach((typeId: string, index: number) => insertMember.run(compositeId, typeId, index));
    db.run("COMMIT");
  } catch (caught) {
    if (db.inTransaction) db.run("ROLLBACK");
    throw caught;
  }
}

function updateGraphTypeCompositeColor(graphKind: "relation" | "group", input: { id: string; typeIds: string[]; colorMain: string; sortOrder: number }, user: CurrentUser, db: Database): void {
  if (user.role !== "admin") throw error(403, { message: "Only admin can update graph type composite colors." });
  const typeIds = normalizeGraphTypeIdsForSettings(input.typeIds, graphKind, db);
  if (input.id === "" || typeIds.length < 2) throw error(400, { message: "Composite graph type color is invalid." });
  const tableName = graphKind === "relation" ? "annotation_relation_type_composite_colors" : "annotation_group_type_composite_colors";
  const memberTableName = graphKind === "relation" ? "annotation_relation_type_composite_color_members" : "annotation_group_type_composite_color_members";
  const typeColumnName = graphKind === "relation" ? "relation_type_id" : "group_type_id";
  const now = new Date().toISOString();
  db.run("BEGIN IMMEDIATE");
  try {
    const result = db.query(`UPDATE ${tableName} SET type_key = ?, color_main = ?, sort_order = ?, updated_at = ? WHERE id = ?`).run(typeIds.join("|"), input.colorMain, input.sortOrder, now, input.id);
    if (result.changes === 0) {
      db.run("ROLLBACK");
      throw error(404, { message: "Composite graph type color was not found." });
    }
    db.query(`DELETE FROM ${memberTableName} WHERE composite_color_id = ?`).run(input.id);
    const insertMember = db.query(`INSERT INTO ${memberTableName} (composite_color_id, ${typeColumnName}, member_order) VALUES (?, ?, ?)`);
    typeIds.forEach((typeId: string, index: number) => insertMember.run(input.id, typeId, index));
    db.run("COMMIT");
  } catch (caught) {
    if (db.inTransaction) db.run("ROLLBACK");
    throw caught;
  }
}

function normalizeGraphTypeIdsForSettings(typeIds: string[], graphKind: "relation" | "group", db: Database): string[] {
  const tableName = graphKind === "relation" ? "annotation_relation_types" : "annotation_group_types";
  const orderRows = db.query<{ id: string }, []>(`SELECT id FROM ${tableName} ORDER BY sort_order, name`).all();
  const validTypeIds = new Set(orderRows.map((row: { id: string }) => row.id));
  const uniqueTypeIds = [...new Set(typeIds.map((typeId: string) => typeId.trim()).filter((typeId: string) => typeId !== ""))];
  if (uniqueTypeIds.some((typeId: string) => !validTypeIds.has(typeId))) throw error(400, { message: "Graph type was not found." });
  return orderRows.map((row: { id: string }) => row.id).filter((typeId: string) => uniqueTypeIds.includes(typeId));
}

function toCategory(row: CategoryRow): AnnotationCategory {
  // DB row の snake_case と数値 flag を、UI と action が使う category record に変換する。
  return {
    id: row.id,
    name: row.name,
    colorMain: row.color_main,
    colorBackground: row.color_background,
    colorText: row.color_text,
    descriptionMarkdown: row.description_markdown,
    sortOrder: row.sort_order,
    isSelectable: toBoolean(row.is_selectable)
  };
}

function toRelationType(row: GraphTypeRow): AnnotationRelationType {
  return toGraphType(row);
}

function toGroupType(row: GraphTypeRow): AnnotationGroupType {
  return toGraphType(row);
}

function toGraphType(row: GraphTypeRow): AnnotationRelationType | AnnotationGroupType {
  // relation/group type の row を domain type に変換し、selectable flag を boolean に戻す。
  return {
    id: row.id,
    name: row.name,
    descriptionMarkdown: row.description_markdown,
    colorMain: row.color_main,
    sortOrder: row.sort_order,
    isSelectable: toBoolean(row.is_selectable)
  };
}

function toCategoryAlias(row: AliasRow): AnnotationCategoryAlias {
  // alias と紐づく category row を、複数カテゴリを持つ alias record として組み立てる。
  return {
    id: row.id,
    name: row.name,
    descriptionMarkdown: row.description_markdown,
    sortOrder: row.sort_order,
    isSelectable: toBoolean(row.is_selectable),
    categoryIds: readAliasCategoryIds(row.category_ids)
  };
}

function toBoolean(value: SqliteBoolean): boolean {
  return value === 1;
}

function readAliasCategoryIds(value: string | null): string[] {
  return value === null ? [] : value.split("|");
}
