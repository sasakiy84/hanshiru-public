// 管理者向けのユーザー一覧、作成、プロフィール更新を扱う repository。
import { error } from "@sveltejs/kit";
import type { Database } from "bun:sqlite";
import { getDatabase } from "$lib/server/db";
import { insertUserRow } from "$lib/server/repositories/user-sql";
import type { CurrentUser, LocaleCode, UserRole } from "$lib/types/domain";

export type AdminUserRecord = { id: string; loginId: string; displayName: string; role: UserRole; locale: LocaleCode | null; createdAt: string };

type AdminUserRow = { id: string; login_id: string; display_name: string; role: UserRole; locale: LocaleCode | null; created_at: string };

export function listAdminUsers(user: CurrentUser, db: Database = getDatabase()): AdminUserRecord[] {
  if (user.role !== "admin") throw error(403, { message: "Only admin can list users." });
  return db.query<AdminUserRow, []>("SELECT id, login_id, display_name, role, locale, created_at FROM users ORDER BY created_at DESC").all().map((row: AdminUserRow) => ({ id: row.id, loginId: row.login_id, displayName: row.display_name, role: row.role, locale: row.locale, createdAt: row.created_at }));
}

export function createUser(input: { loginId: string; displayName: string; role: UserRole; passwordHash: string }, user: CurrentUser, db: Database = getDatabase()): void {
  if (user.role !== "admin") throw error(403, { message: "Only admin can create users." });
  const now = new Date().toISOString();
  insertUserRow(db, {
    id: crypto.randomUUID(),
    loginId: input.loginId,
    displayName: input.displayName,
    role: input.role,
    locale: "ja",
    passwordHash: input.passwordHash,
    createdAt: now,
    updatedAt: now
  });
}

export function updateUserProfile(input: { id: string; displayName: string; role: UserRole }, user: CurrentUser, db: Database = getDatabase()): void {
  if (user.role !== "admin") throw error(403, { message: "Only admin can update users." });
  if (input.displayName.trim() === "") throw error(400, { message: "Display name is required." });
  const result = db.query("UPDATE users SET display_name = ?, role = ?, updated_at = ? WHERE id = ?").run(input.displayName, input.role, new Date().toISOString(), input.id);
  if (result.changes === 0) throw error(404, { message: "User was not found." });
}
