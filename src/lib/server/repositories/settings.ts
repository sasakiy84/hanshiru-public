// アプリ設定、ユーザーの表示言語、画像 URL 構築を扱う repository。
import { error } from "@sveltejs/kit";
import type { Database } from "bun:sqlite";
import { getDatabase } from "$lib/server/db";
import { protectedDocumentImageBaseUrl } from "$lib/server/dataset-files";
import { upsertSettingRow } from "$lib/server/repositories/settings-sql";
import type { CurrentUser, LocaleCode } from "$lib/types/domain";

const defaultImagePathTemplate = "{documentFolder}/{pageFileName}";

export function upsertSetting(key: string, value: string, user: CurrentUser, db: Database = getDatabase()): void {
  if (user.role !== "admin") throw error(403, { message: "Only admin can update settings." });
  upsertSettingRow(db, { key, value, updatedByUserId: user.id, updatedAt: new Date().toISOString() });
}

export function retrieveSetting(key: string, fallback: string, db: Database = getDatabase()): string {
  return db.query<{ value: string }, [string]>("SELECT value FROM app_settings WHERE key = ?").get(key)?.value ?? fallback;
}

export function retrieveImageBaseUrl(db: Database = getDatabase()): string {
  return normalizeImageBaseUrl(retrieveSetting("image_base_url", protectedDocumentImageBaseUrl, db));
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
  const baseUrl = retrieveImageBaseUrl(db);
  const template = retrieveSetting("image_path_template", defaultImagePathTemplate, db);
  return pages.map(({ documentFolder, pageFileName }) => {
    const path = template
      .replaceAll("{documentFolder}", encodeURIComponent(documentFolder))
      .replaceAll("{pageFileName}", encodeURIComponent(pageFileName));
    return baseUrl === "" ? path : `${baseUrl}/${path}`;
  });
}

function normalizeImageBaseUrl(configuredBaseUrl: string): string {
  const baseUrl = configuredBaseUrl.replace(/\/$/, "");
  // 旧demo設定はstatic公開URLなので、DB更新前でも認証付きendpointへ切り替える。
  return baseUrl === "" || baseUrl === "/datasets/images" ? protectedDocumentImageBaseUrl : baseUrl;
}
