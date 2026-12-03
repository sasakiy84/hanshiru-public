import { isRedirect, type Cookies } from "@sveltejs/kit";
import { describe, expect, it, vi } from "vitest";
import { readBasePath } from "../src/lib/server/base-path.js";
import { clearSession, requireAdmin, setSessionCookie } from "../src/lib/server/auth";
import { parseProtectedDocumentImageReference } from "../src/lib/server/dataset-files";
import { buildImageUrl } from "../src/lib/server/repositories/settings";
import { enforceRouteAuthentication } from "../src/hooks.server";
import { load as loadLogin } from "../src/routes/login/+page.server";
import { POST as updateLocale } from "../src/routes/api/locale/+server";
import { messagesByLocale } from "../src/lib/i18n/messages";
import type { CurrentUser } from "../src/lib/types/domain";
import { createMigratedTestDatabase } from "./helpers/test-database";

const prefix = process.env.HANSHIRU_BASE_PATH ?? "";
const user: CurrentUser = { id: "user", loginId: "user", displayName: "User", role: "annotator", locale: "ja" };

function captureRedirect(run: () => unknown): string {
  try {
    run();
  } catch (caught) {
    if (isRedirect(caught)) return caught.location;
    throw caught;
  }
  throw new Error("Expected redirect");
}

function createCookies(): Cookies {
  return { get: vi.fn(), getAll: () => [], set: vi.fn(), delete: vi.fn(), serialize: () => "" };
}

describe("base path configuration", () => {
  it.each(["", "/hanshiru", "/tools/hanshiru", "/hanshiru-v2"])("accepts the deployment path %s", (value) => {
    expect(readBasePath(value)).toBe(value);
  });

  it.each(["/", "hanshiru", "/hanshiru/", "//example.com", "/a/../b", "/a/./b", "/a?b", "/a#b", "/a\\b", "/a b"])("rejects an ambiguous deployment path %s", (value) => {
    expect(() => readBasePath(value)).toThrow("HANSHIRU_BASE_PATH");
  });
});

describe("authentication under the configured base path", () => {
  it("keeps login and role redirects inside the application", async () => {
    expect(captureRedirect(() => enforceRouteAuthentication("/tasks", null, messagesByLocale.ja))).toBe(`${prefix}/login`);
    expect(captureRedirect(() => requireAdmin(user))).toBe(`${prefix}/tasks`);
    await expect(loadLogin({ locals: { currentUser: user } } as Parameters<typeof loadLogin>[0])).rejects.toMatchObject({ location: `${prefix}/tasks` });
  });

  it("sets and deletes the session cookie at the same application path", () => {
    const cookies = createCookies();
    setSessionCookie(cookies, "test-session");
    expect(cookies.set).toHaveBeenCalledWith("hanshiru_session", "test-session", expect.objectContaining({ path: prefix || "/", httpOnly: true, sameSite: "lax" }));
    clearSession(cookies);
    expect(cookies.delete).toHaveBeenCalledWith("hanshiru_session", { path: prefix || "/" });
  });

  it.each(["", "https://other.example/tasks", "/outside", `${prefix || "/hanshiru"}-other/tasks`])("keeps locale return path %s inside the application", async (returnTo) => {
    const cookies = createCookies();
    const request = new Request(`http://example.test${prefix}/api/locale`, {
      method: "POST", body: new URLSearchParams({ locale: "en", returnTo }),
    });
    await expect(updateLocale({ request, cookies, locals: { currentUser: null } } as Parameters<typeof updateLocale>[0])).rejects.toMatchObject({ location: prefix === "" && returnTo.startsWith("/") ? returnTo : `${prefix}/` });
    expect(cookies.set).toHaveBeenCalledWith("hanshiru_locale", "en", expect.objectContaining({ path: prefix || "/" }));
  });

  it("preserves a valid locale return URL including its query and fragment", async () => {
    const request = new Request(`http://example.test${prefix}/api/locale`, {
      method: "POST", body: new URLSearchParams({ locale: "en", returnTo: `${prefix}/tasks?taskId=one&lang=ja#pages` }),
    });
    await expect(updateLocale({ request, cookies: createCookies(), locals: { currentUser: null } } as Parameters<typeof updateLocale>[0])).rejects.toMatchObject({ location: `${prefix}/tasks?taskId=one#pages` });
  });
});

describe("image URLs under the configured base path", () => {
  it("adds the base path to local images without storing it in the database", () => {
    const fixture = createMigratedTestDatabase("hanshiru-base-path-");
    try {
      const now = new Date().toISOString();
      fixture.db.query("INSERT INTO users (id, login_id, display_name, role, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(user.id, user.loginId, user.displayName, "admin", "test-hash", now, now);
      for (const setting of ["/media/documents", "/media/documents/"]) {
        fixture.db.query("INSERT INTO app_settings (key, value, updated_by_user_id, updated_at) VALUES ('image_base_url', ?, 'user', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(setting, new Date().toISOString());
        const imageUrl = buildImageUrl("doc folder", "001.jpg", fixture.db);
        expect(imageUrl).toBe(`${prefix}/media/documents/doc%20folder/001.jpg`);
        expect(parseProtectedDocumentImageReference(imageUrl)).toEqual({ documentFolder: "doc folder", pageFileName: "001.jpg" });
      }
      fixture.db.query("UPDATE app_settings SET value = 'https://images.example/images' WHERE key = 'image_base_url'").run();
      expect(buildImageUrl("doc", "001.jpg", fixture.db)).toBe("https://images.example/images/doc/001.jpg");
      expect(parseProtectedDocumentImageReference(`${prefix}/media/documents/doc%2Foutside/001.jpg`)).toBeNull();
    } finally {
      fixture.cleanup();
    }
  });
});
