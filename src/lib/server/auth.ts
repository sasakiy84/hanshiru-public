import { basePath } from "./base-path.js";
import { createHash, randomBytes } from "node:crypto";
import { redirect } from "@sveltejs/kit";
import type { Cookies } from "@sveltejs/kit";
import { getDatabase } from "$lib/server/db";
import { hashPassword, verifyPassword } from "$lib/server/password";
import type { CurrentUser, UserRole } from "$lib/types/domain";

export const sessionCookieName = "hanshiru_session";
const sessionLifetimeMs = 1000 * 60 * 60 * 24 * 14;

type UserRow = {
  id: string;
  login_id: string;
  display_name: string;
  role: UserRole;
  locale: "ja" | "en" | null;
  password_hash: string;
};

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("base64url");
}

export async function loginWithPassword(loginId: string, password: string): Promise<{ token: string; user: CurrentUser } | null> {
  const db = getDatabase();
  const user = db.query<UserRow, [string]>("SELECT * FROM users WHERE login_id = ?").get(loginId);
  if (user === null) {
    return null;
  }

  const verification = await verifyPassword(password, user.password_hash);
  if (!verification.valid) {
    return null;
  }

  if (verification.needsRehash) {
    db.query("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?").run(await hashPassword(password), new Date().toISOString(), user.id);
  }

  const token = randomBytes(32).toString("base64url");
  db.query("INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)").run(
    crypto.randomUUID(),
    user.id,
    hashSessionToken(token),
    new Date(Date.now() + sessionLifetimeMs).toISOString(),
    new Date().toISOString()
  );

  return {
    token,
    user: toCurrentUser(user)
  };
}

export function retrieveCurrentUserFromCookie(cookies: Cookies): CurrentUser | null {
  // session cookie から有効期限内の session と user を引き、無効な cookie は匿名扱いにする。
  const token = cookies.get(sessionCookieName);
  if (token === undefined) {
    return null;
  }

  const row = getDatabase()
    .query<UserRow, [string, string]>(
      `SELECT users.*
       FROM sessions
       JOIN users ON users.id = sessions.user_id
       WHERE sessions.token_hash = ? AND sessions.expires_at > ?`
    )
    .get(hashSessionToken(token), new Date().toISOString());

  return row === null ? null : toCurrentUser(row);
}

export function setSessionCookie(cookies: Cookies, token: string): void {
  // session id を HTTP-only cookie に保存し、開発環境以外では secure 属性を付ける。
  cookies.set(sessionCookieName, token, {
    path: basePath || "/",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: sessionLifetimeMs / 1000
  });
}

export function clearSession(cookies: Cookies): void {
  // DB の session を消してから cookie も期限切れにし、片方だけ残らないようにする。
  const token = cookies.get(sessionCookieName);
  if (token !== undefined) {
    getDatabase().query("DELETE FROM sessions WHERE token_hash = ?").run(hashSessionToken(token));
  }
  cookies.delete(sessionCookieName, { path: basePath || "/" });
}

export function requireLogin(user: CurrentUser | null): CurrentUser {
  // route/action の入口でログイン必須を表現し、未ログインなら共通の 401 を投げる。
  if (user === null) {
    throw redirect(303, `${basePath}/login`);
  }
  return user;
}

export function requireAdmin(user: CurrentUser | null): CurrentUser {
  // admin 専用処理の入口で role を確認し、権限不足を共通の 403 にする。
  const currentUser = requireLogin(user);
  if (currentUser.role !== "admin") {
    throw redirect(303, `${basePath}/tasks`);
  }
  return currentUser;
}

function toCurrentUser(row: UserRow): CurrentUser {
  // DB row を hooks や repository が使う current user の形へ変換する。
  return {
    id: row.id,
    loginId: row.login_id,
    displayName: row.display_name,
    role: row.role,
    locale: row.locale
  };
}
