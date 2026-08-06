import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isRedirect, type Cookies } from "@sveltejs/kit";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { hashPassword } from "../src/lib/server/password";
import { actions as loginActions } from "../src/routes/login/+page.server";
import { POST as updateLocale } from "../src/routes/api/locale/+server";
import type { CurrentUser } from "../src/lib/types/domain";
import { createMigratedTestDatabase, type MigratedTestDatabase } from "./helpers/test-database";

const user: CurrentUser = { id: "user", loginId: "user", displayName: "User", role: "annotator", locale: "ja" };
let fixture: MigratedTestDatabase;

beforeEach(async () => {
  fixture = createMigratedTestDatabase("hanshiru-activity-markers-", 6);
  const now = new Date().toISOString();
  fixture.db.query("INSERT INTO users (id, login_id, display_name, role, locale, password_hash, created_at, updated_at) VALUES (?, ?, ?, 'annotator', 'ja', ?, ?, ?)").run(user.id, user.loginId, user.displayName, await hashPassword("correct-password"), now, now);
});

afterEach(() => fixture.cleanup());

describe("activity success markers", () => {
  it("sets the authenticated actor only after a successful login", async () => {
    const locals: App.Locals = { currentUser: null, locale: "ja", messages: messagesByLocale.ja };
    const cookies = createCookies();
    let caught: unknown;
    try {
      await loginActions.login!({ request: loginRequest("correct-password"), cookies, locals } as Parameters<NonNullable<typeof loginActions.login>>[0]);
    } catch (error) {
      caught = error;
    }
    expect(isRedirect(caught)).toBe(true);
    expect(locals.activityEvent).toEqual({ eventCode: "session.login", actor: user });

    const failedLocals: App.Locals = { currentUser: null, locale: "ja", messages: messagesByLocale.ja };
    await loginActions.login!({ request: loginRequest("wrong-password"), cookies: createCookies(), locals: failedLocals } as Parameters<NonNullable<typeof loginActions.login>>[0]);
    expect(failedLocals.activityEvent).toBeUndefined();
  });

  it("marks only a valid authenticated locale update", async () => {
    const locals: App.Locals = { currentUser: user, locale: "ja", messages: messagesByLocale.ja };
    await expectRedirect(updateLocale({ request: localeRequest("en"), cookies: createCookies(), locals } as Parameters<typeof updateLocale>[0]));
    expect(locals.activityEvent).toEqual({ eventCode: "preference.locale.updated", actor: user });
    expect(fixture.db.query<{ locale: string }, [string]>("SELECT locale FROM users WHERE id = ?").get(user.id)?.locale).toBe("en");

    const invalidLocals: App.Locals = { currentUser: user, locale: "ja", messages: messagesByLocale.ja };
    await expectRedirect(updateLocale({ request: localeRequest("invalid"), cookies: createCookies(), locals: invalidLocals } as Parameters<typeof updateLocale>[0]));
    expect(invalidLocals.activityEvent).toBeUndefined();
  });
});

function loginRequest(password: string): Request {
  const form = new FormData();
  form.set("loginId", user.loginId);
  form.set("password", password);
  return new Request("http://example.test/login?/login", { method: "POST", body: form });
}

function localeRequest(locale: string): Request {
  const form = new FormData();
  form.set("locale", locale);
  form.set("returnTo", "/tasks");
  return new Request("http://example.test/api/locale", { method: "POST", body: form });
}

function createCookies(): Cookies {
  const values = new Map<string, string>();
  return {
    get: (name: string) => values.get(name),
    getAll: () => [...values].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => { values.set(name, value); },
    delete: (name: string) => { values.delete(name); },
    serialize: () => ""
  } as Cookies;
}

async function expectRedirect(result: unknown): Promise<void> {
  let caught: unknown;
  try {
    await result;
  } catch (error) {
    caught = error;
  }
  expect(isRedirect(caught)).toBe(true);
}
