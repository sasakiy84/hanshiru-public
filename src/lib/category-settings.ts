import type {
  AnnotationCategory,
  AnnotationCategoryAlias,
} from "./types/domain";
import { isRecord } from "./annotation/annotation-payload";

export type CategorySettingsDraft = {
  categories: Array<
    Pick<
      AnnotationCategory,
      "id" | "name" | "colorMain" | "descriptionMarkdown" | "isSelectable"
    >
  >;
  aliases: Array<
    Pick<
      AnnotationCategoryAlias,
      "id" | "name" | "descriptionMarkdown" | "isSelectable" | "categoryIds"
    >
  >;
};
export type CategorySettingsSaveRequest = CategorySettingsDraft & {
  baseFingerprint: string;
};

export function createCategorySettingsDraft(
  categories: AnnotationCategory[],
  aliases: AnnotationCategoryAlias[],
): CategorySettingsDraft {
  return {
    categories: categories.map(
      ({ id, name, colorMain, descriptionMarkdown, isSelectable }) => ({
        id,
        name,
        colorMain,
        descriptionMarkdown,
        isSelectable,
      }),
    ),
    aliases: aliases.map(
      ({ id, name, descriptionMarkdown, isSelectable, categoryIds }) => ({
        id,
        name,
        descriptionMarkdown,
        isSelectable,
        categoryIds: [...categoryIds],
      }),
    ),
  };
}

export function parseCategorySettingsSaveRequest(
  value: unknown,
): CategorySettingsSaveRequest | null {
  if (
    !isRecord(value) ||
    typeof value.baseFingerprint !== "string" ||
    !/^[a-f0-9]{64}$/.test(value.baseFingerprint) ||
    !Array.isArray(value.categories) ||
    !Array.isArray(value.aliases)
  )
    return null;
  const categories: CategorySettingsDraft["categories"] = [];
  const aliases: CategorySettingsDraft["aliases"] = [];
  for (const category of value.categories) {
    if (
      !isSettingRow(category) ||
      typeof category.colorMain !== "string" ||
      category.colorMain.trim() === "" ||
      (category.isSelectable && category.name.trim() === "")
    )
      return null;
    categories.push({
      id: category.id,
      name: category.name.trim(),
      colorMain: category.colorMain,
      descriptionMarkdown: category.descriptionMarkdown,
      isSelectable: category.isSelectable,
    });
  }
  for (const alias of value.aliases) {
    if (
      !isSettingRow(alias) ||
      alias.name.trim() === "" ||
      !Array.isArray(alias.categoryIds) ||
      alias.categoryIds.length === 0 ||
      !alias.categoryIds.every(
        (id: unknown) => typeof id === "string" && id !== "",
      )
    )
      return null;
    aliases.push({
      id: alias.id,
      name: alias.name.trim(),
      descriptionMarkdown: alias.descriptionMarkdown,
      isSelectable: alias.isSelectable,
      categoryIds: [...alias.categoryIds],
    });
  }
  return { baseFingerprint: value.baseFingerprint, categories, aliases };
}

function isSettingRow(value: unknown): value is {
  id: string;
  name: string;
  descriptionMarkdown: string;
  isSelectable: boolean;
  [key: string]: unknown;
} {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    value.id !== "" &&
    typeof value.name === "string" &&
    typeof value.descriptionMarkdown === "string" &&
    typeof value.isSelectable === "boolean"
  );
}

export function moveCategorySetting<T>(
  rows: T[],
  index: number,
  direction: -1 | 1,
): T[] {
  const target = index + direction;
  if (index < 0 || index >= rows.length || target < 0 || target >= rows.length)
    return rows;
  const reordered = [...rows];
  [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
  return reordered;
}
