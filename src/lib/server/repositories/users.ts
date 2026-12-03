// 管理者向けのユーザー一覧、作成、プロフィール更新を扱う repository。
import { error } from "@sveltejs/kit";
import type { Database } from "bun:sqlite";
import { getDatabase } from "$lib/server/db";
import { insertUserRow } from "$lib/server/repositories/user-sql";
import type { CurrentUser, LocaleCode, UserRole } from "$lib/types/domain";

export type AdminUserRecord = {
  id: string;
  loginId: string;
  displayName: string;
  role: UserRole;
  locale: LocaleCode | null;
  createdAt: string;
};

type AdminUserRow = {
  id: string;
  login_id: string;
  display_name: string;
  role: UserRole;
  locale: LocaleCode | null;
  created_at: string;
};

export function listAdminUsers(
  user: CurrentUser,
  db: Database = getDatabase(),
): AdminUserRecord[] {
  if (user.role !== "admin")
    throw error(403, { message: "Only admin can list users." });
  return db
    .query<AdminUserRow, []>(
      "SELECT id, login_id, display_name, role, locale, created_at FROM users ORDER BY created_at DESC",
    )
    .all()
    .map((row: AdminUserRow) => ({
      id: row.id,
      loginId: row.login_id,
      displayName: row.display_name,
      role: row.role,
      locale: row.locale,
      createdAt: row.created_at,
    }));
}

export function createUser(
  input: {
    loginId: string;
    displayName: string;
    role: UserRole;
    passwordHash: string;
  },
  user: CurrentUser,
  db: Database = getDatabase(),
): string {
  db.run("BEGIN IMMEDIATE");
  try {
    if (
      db
        .query<
          { role: UserRole },
          [string]
        >("SELECT role FROM users WHERE id=?")
        .get(user.id)?.role !== "admin"
    )
      throw error(403, { message: "Only admin can create users." });
    if (
      input.loginId.trim() === "" ||
      input.displayName.trim() === "" ||
      (input.role !== "admin" && input.role !== "annotator")
    )
      throw error(400, { message: "User fields are invalid." });
    if (
      db.query("SELECT id FROM users WHERE login_id=?").get(input.loginId) !==
      null
    )
      throw error(409, { message: "Login ID is already registered." });
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    insertUserRow(db, {
      id,
      loginId: input.loginId,
      displayName: input.displayName,
      role: input.role,
      locale: "ja",
      passwordHash: input.passwordHash,
      createdAt: now,
      updatedAt: now,
    });
    db.run("COMMIT");
    return id;
  } catch (caught) {
    if (db.inTransaction) db.run("ROLLBACK");
    throw caught;
  }
}

// パスワードとsessionの失効を同じtransactionに閉じ、本人が操作中のsessionだけを残す。
export function replaceUserPassword(
  targetUserId: string,
  passwordHash: string,
  user: CurrentUser,
  currentSessionHash: string | null,
  db: Database = getDatabase(),
): { userId: string; loginId: string } {
  db.run("BEGIN IMMEDIATE");
  try {
    const actor = db
      .query<{ role: UserRole }, [string]>("SELECT role FROM users WHERE id=?")
      .get(user.id);
    if (actor === null || (targetUserId !== user.id && actor.role !== "admin"))
      throw error(403, { message: "Cannot issue another user's password." });
    const target = db
      .query<
        { id: string; login_id: string },
        [string]
      >("SELECT id,login_id FROM users WHERE id=?")
      .get(targetUserId);
    if (target === null) throw error(404, { message: "User was not found." });
    db.query("UPDATE users SET password_hash=?,updated_at=? WHERE id=?").run(
      passwordHash,
      new Date().toISOString(),
      target.id,
    );
    const keepSessionHash =
      targetUserId === user.id ? currentSessionHash : null;
    db.query(
      "DELETE FROM sessions WHERE user_id=? AND (? IS NULL OR token_hash<>?)",
    ).run(target.id, keepSessionHash, keepSessionHash);
    db.run("COMMIT");
    return { userId: target.id, loginId: target.login_id };
  } catch (caught) {
    if (db.inTransaction) db.run("ROLLBACK");
    throw caught;
  }
}

export function updateUserProfile(
  input: { id: string; displayName: string; role: UserRole },
  user: CurrentUser,
  db: Database = getDatabase(),
): void {
  if (user.role !== "admin")
    throw error(403, { message: "Only admin can update users." });
  if (input.displayName.trim() === "")
    throw error(400, { message: "Display name is required." });
  const result = db
    .query(
      "UPDATE users SET display_name = ?, role = ?, updated_at = ? WHERE id = ?",
    )
    .run(input.displayName, input.role, new Date().toISOString(), input.id);
  if (result.changes === 0)
    throw error(404, { message: "User was not found." });
}
