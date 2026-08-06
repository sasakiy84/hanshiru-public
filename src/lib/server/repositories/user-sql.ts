// userのSQLite保存形式だけを扱う。認可、ID、時刻、password hash生成は呼び出し側が担う。
import type { Database } from "bun:sqlite";
import type { LocaleCode, UserRole } from "$lib/types/domain";

export type UserRowInsert = {
  id: string;
  loginId: string;
  displayName: string;
  role: UserRole;
  locale: LocaleCode;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
};

export function insertUserRow(db: Database, input: UserRowInsert): void {
  db.query(
    `INSERT INTO users
       (id, login_id, display_name, role, locale, password_hash, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    input.id,
    input.loginId,
    input.displayName,
    input.role,
    input.locale,
    input.passwordHash,
    input.createdAt,
    input.updatedAt,
  );
}
