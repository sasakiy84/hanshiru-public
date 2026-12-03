// アプリ設定、ユーザーの表示言語、画像 URL 構築を扱う repository。
import { basePath } from "../base-path.js";
import { error } from "@sveltejs/kit";
import type { Database } from "bun:sqlite";
import { getDatabase } from "../db";
import { configuredImageRoot, protectedDocumentImageBaseUrl } from "../dataset-files";
import { upsertSettingRow } from "./settings-sql";
import type { CurrentUser, LocaleCode } from "../../types/domain";

const defaultImagePathTemplate = "{documentFolder}/{pageFileName}";

export function upsertSetting(key: string, value: string, user: CurrentUser, db: Database = getDatabase()): void {
  if (user.role !== "admin") throw error(403, { message: "Only admin can update settings." });
  upsertSettingRow(db, { key, value, updatedByUserId: user.id, updatedAt: new Date().toISOString() });
}

export function retrieveSetting(key: string, fallback: string, db: Database = getDatabase()): string {
  return db.query<{ value: string }, [string]>("SELECT value FROM app_settings WHERE key = ?").get(key)?.value ?? fallback;
}

export function retrieveImageRootDirectory(db: Database = getDatabase()): string {
  return retrieveSetting("image_root_directory", "", db).trim() || configuredImageRoot();
}

export function retrieveImageBaseUrl(db: Database = getDatabase()): string {
  return retrieveSetting("image_base_url", protectedDocumentImageBaseUrl, db).replace(/\/$/, "");
}

export function updateUserLocale(userId: string, locale: LocaleCode, db: Database = getDatabase()): void {
  db.query("UPDATE users SET locale = ?, updated_at = ? WHERE id = ?").run(locale, new Date().toISOString(), userId);
}

export function buildImageUrl(documentFolder: string, pageFileName: string, db: Database = getDatabase()): string {
  return buildImageUrls([{ documentFolder, pageFileName }], db)[0];
}

export function buildImageUrls(
  pages: Array<{ documentFolder: string; pageFileName: string }>,
  db: Database = getDatabase(),
): string[] {
  // 一覧表示でも app_settings の参照をページ数分繰り返さないよう、設定を一度だけ取得して展開する。
  const configuredBaseUrl = retrieveImageBaseUrl(db);
  const baseUrl = configuredBaseUrl === protectedDocumentImageBaseUrl
    ? `${basePath}${configuredBaseUrl}`
    : configuredBaseUrl;
  const template = retrieveSetting("image_path_template", defaultImagePathTemplate, db);
  return pages.map(({ documentFolder, pageFileName }) => {
    const path = template
      .replaceAll("{documentFolder}", encodeURIComponent(documentFolder))
      .replaceAll("{pageFileName}", encodeURIComponent(pageFileName));
    return `${baseUrl}/${path}`;
  });
}
