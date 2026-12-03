import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Cookies } from "@sveltejs/kit";
import {
  generatePassword,
  hashPassword,
  verifyPassword,
} from "../src/lib/server/password";
import {
  hashSessionToken,
  loginWithPassword,
  sessionCookieName,
} from "../src/lib/server/auth";
import { replaceUserPassword } from "../src/lib/server/repositories/users";
import {
  parseIssuedPassword,
  type IssuedPassword,
} from "../src/lib/password-issuance";
import { POST as createAccount } from "../src/routes/api/admin/users/+server";
import { POST as regenerate } from "../src/routes/api/users/[userId]/password/+server";
import { messagesByLocale } from "../src/lib/i18n/messages";
import type { CurrentUser } from "../src/lib/types/domain";
import {
  createMigratedTestDatabase,
  type MigratedTestDatabase,
} from "./helpers/test-database";

const admin: CurrentUser = {
  id: "admin",
  loginId: "admin",
  displayName: "Admin",
  role: "admin",
  locale: "ja",
};
const annotator: CurrentUser = {
  id: "annotator",
  loginId: "annotator",
  displayName: "Annotator",
  role: "annotator",
  locale: "ja",
};
let fixture: MigratedTestDatabase;
let previousPassword: string;
let headers: Record<string, string>;

beforeEach(async () => {
  fixture = createMigratedTestDatabase("hanshiru-passwords-");
  previousPassword = generatePassword();
  headers = {};
  const hash = await hashPassword(previousPassword);
  for (const user of [admin, annotator])
    fixture.db
      .query(
        "INSERT INTO users(id,login_id,display_name,role,locale,password_hash,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
      )
      .run(
        user.id,
        user.loginId,
        user.displayName,
        user.role,
        "ja",
        hash,
        "2026-01-01",
        "2026-01-01",
      );
});
afterEach(() => fixture.cleanup());

function session(userId: string): { token: string; id: string } {
  const token = generatePassword();
  const id = crypto.randomUUID();
  fixture.db
    .query(
      "INSERT INTO sessions(id,user_id,token_hash,expires_at,created_at) VALUES(?,?,?,?,?)",
    )
    .run(
      id,
      userId,
      hashSessionToken(token),
      new Date(Date.now() + 60000).toISOString(),
      new Date().toISOString(),
    );
  return { token, id };
}
function storedHash(userId: string): string {
  const row = fixture.db
    .query<
      { password_hash: string },
      [string]
    >("SELECT password_hash FROM users WHERE id=?")
    .get(userId);
  if (row === null) throw new Error("User not found in test database");
  return row.password_hash;
}
async function readCredential(response: Response): Promise<IssuedPassword> {
  const credential = parseIssuedPassword(await response.json());
  if (credential === null)
    throw new Error("Invalid password issuance response");
  return credential;
}
async function runCreate(
  user: CurrentUser | null,
  body: string,
): Promise<Response> {
  return await createAccount({
    request: new Request("http://example.test/api/admin/users", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    }),
    locals: { currentUser: user, locale: "ja", messages: messagesByLocale.ja },
    setHeaders: (values: Record<string, string>) => {
      headers = values;
    },
  } as Parameters<typeof createAccount>[0]);
}
async function runRegenerate(
  user: CurrentUser | null,
  target: string,
  token?: string,
): Promise<Response> {
  const cookies: Cookies = {
    get: (name) => (name === sessionCookieName ? token : undefined),
    getAll: () =>
      token === undefined ? [] : [{ name: sessionCookieName, value: token }],
    set: () => {
      throw new Error("Unexpected cookie mutation");
    },
    delete: () => {
      throw new Error("Unexpected cookie mutation");
    },
    serialize: () => "",
  };
  return await regenerate({
    request: new Request(`http://example.test/api/users/${target}/password`, {
      method: "POST",
    }),
    params: { userId: target },
    cookies,
    locals: { currentUser: user, locale: "ja", messages: messagesByLocale.ja },
    setHeaders: (values: Record<string, string>) => {
      headers = values;
    },
  } as Parameters<typeof regenerate>[0]);
}

describe("password issuance", () => {
  it("creates an account with a random password, stores only its hash, and permits login", async () => {
    const response = await runCreate(
      admin,
      JSON.stringify({
        loginId: "new-account",
        displayName: "New account",
        role: "annotator",
      }),
    );
    expect(response.status).toBe(201);
    expect(headers["cache-control"]).toBe("no-store");
    const credential = await readCredential(response);
    expect(
      (await verifyPassword(credential.password, storedHash(credential.userId)))
        .valid,
    ).toBe(true);
    expect(
      fixture.db.serialize().includes(Buffer.from(credential.password)),
    ).toBe(false);
    expect(
      (await loginWithPassword(credential.loginId, credential.password))?.user
        .id,
    ).toBe(credential.userId);
  });

  it("rejects malformed and invalid user fields before creating an account", async () => {
    for (const body of [
      "{",
      "null",
      JSON.stringify({ loginId: "", displayName: "Name", role: "annotator" }),
      JSON.stringify({ loginId: "new", displayName: "Name", role: "owner" }),
      JSON.stringify({
        loginId: "new",
        displayName: "Name",
        role: "annotator",
        password: true,
      }),
    ]) {
      const response = await runCreate(admin, body);
      expect(response.status).toBe(400);
    }
    expect(
      fixture.db
        .query<{ count: number }, []>("SELECT COUNT(*) AS count FROM users")
        .get()?.count,
    ).toBe(2);
  });

  it("rejects duplicate login IDs without replacing the existing password", async () => {
    const before = storedHash(annotator.id);
    const response = await runCreate(
      admin,
      JSON.stringify({
        loginId: annotator.loginId,
        displayName: "Replacement",
        role: "admin",
      }),
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: {
        code: "login_id_exists",
        reason: messagesByLocale.ja.loginIdExists,
      },
    });
    expect(storedHash(annotator.id) === before).toBe(true);
  });

  it("requires administrator authorization for account creation, including the database role", async () => {
    expect((await runCreate(null, "{")).status).toBe(401);
    expect((await runCreate(annotator, "{")).status).toBe(403);
    expect(
      (
        await runCreate(
          { ...annotator, role: "admin" },
          JSON.stringify({
            loginId: "new",
            displayName: "New",
            role: "annotator",
          }),
        )
      ).status,
    ).toBe(403);
  });

  it("allows a user to regenerate their password while keeping only their current session", async () => {
    const current = session(annotator.id);
    session(annotator.id);
    const administrator = session(admin.id);
    const response = await runRegenerate(
      annotator,
      annotator.id,
      current.token,
    );
    expect(response.status).toBe(200);
    expect(headers["cache-control"]).toBe("no-store");
    const credential = await readCredential(response);
    expect(
      (await verifyPassword(credential.password, storedHash(annotator.id)))
        .valid,
    ).toBe(true);
    expect(
      (await verifyPassword(previousPassword, storedHash(annotator.id))).valid,
    ).toBe(false);
    expect(
      fixture.db
        .query<{ id: string }, []>("SELECT id FROM sessions ORDER BY id")
        .all()
        .map((row) => row.id)
        .sort(),
    ).toEqual([current.id, administrator.id].sort());
    expect(
      fixture.db.serialize().includes(Buffer.from(credential.password)),
    ).toBe(false);
  });

  it("allows an administrator to replace another user's password and revoke every target session", async () => {
    const current = session(admin.id);
    session(annotator.id);
    session(annotator.id);
    const response = await runRegenerate(admin, annotator.id, current.token);
    expect(response.status).toBe(200);
    const credential = await readCredential(response);
    expect(credential.userId).toBe(annotator.id);
    expect(
      (await verifyPassword(credential.password, storedHash(annotator.id)))
        .valid,
    ).toBe(true);
    expect(
      (await verifyPassword(previousPassword, storedHash(annotator.id))).valid,
    ).toBe(false);
    expect(
      fixture.db
        .query<{ id: string }, []>("SELECT id FROM sessions")
        .all()
        .map((row) => row.id),
    ).toEqual([current.id]);
  });

  it("rejects anonymous, other-user, stale administrator, and missing-user requests", async () => {
    const before = storedHash(admin.id);
    expect((await runRegenerate(null, annotator.id)).status).toBe(401);
    expect((await runRegenerate(annotator, admin.id)).status).toBe(403);
    expect(
      (await runRegenerate({ ...annotator, role: "admin" }, admin.id)).status,
    ).toBe(403);
    expect((await runRegenerate(admin, "missing-user")).status).toBe(404);
    expect(storedHash(admin.id) === before).toBe(true);
  });

  it("rolls back the password change when session revocation fails", async () => {
    const before = storedHash(annotator.id);
    session(annotator.id);
    fixture.db.run(
      "CREATE TRIGGER fail_session_delete BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT,'session revocation failed'); END",
    );
    const replacement = await hashPassword(generatePassword());
    expect(() =>
      replaceUserPassword(annotator.id, replacement, admin, null),
    ).toThrow("session revocation failed");
    expect(storedHash(annotator.id) === before).toBe(true);
    expect(
      fixture.db
        .query<{ count: number }, []>("SELECT COUNT(*) AS count FROM sessions")
        .get()?.count,
    ).toBe(1);
  });

  it("generates distinct 24-character passwords and rejects malformed issuance responses", () => {
    const first = generatePassword();
    const second = generatePassword();
    expect(/^[A-Za-z0-9_-]{24}$/.test(first)).toBe(true);
    expect(first !== second).toBe(true);
    expect(
      parseIssuedPassword({
        userId: annotator.id,
        loginId: annotator.loginId,
        password: first,
      }) !== null,
    ).toBe(true);
    expect(
      parseIssuedPassword({
        userId: "",
        loginId: annotator.loginId,
        password: first,
      }) === null,
    ).toBe(true);
    expect(
      parseIssuedPassword({
        userId: annotator.id,
        loginId: annotator.loginId,
        password: 0,
      }) === null,
    ).toBe(true);
  });
});
