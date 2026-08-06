import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Database } from "bun:sqlite";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { resolveLocale } from "../src/lib/i18n/server";
import { updateUserLocale } from "../src/lib/server/repositories";
import type { CurrentUser } from "../src/lib/types/domain";

const user: CurrentUser = { id: "user-1", loginId: "user", displayName: "User", role: "annotator", locale: "ja" };

describe("locale resolution", () => {
  it("uses query locale before user setting, cookie, Accept-Language, and fallback", () => {
    const request = new Request("http://example.test/tasks?lang=en", {
      headers: {
        cookie: "hanshiru_locale=ja",
        "accept-language": "ja,en;q=0.8"
      }
    });

    expect(resolveLocale(request, user)).toBe("en");
    expect(user.locale).toBe("ja");
  });

  it("falls back from user setting to cookie, Accept-Language, then ja", () => {
    expect(resolveLocale(new Request("http://example.test/tasks"), { ...user, locale: "en" })).toBe("en");
    expect(resolveLocale(new Request("http://example.test/tasks", { headers: { cookie: "hanshiru_locale=en" } }), { ...user, locale: null })).toBe("en");
    expect(resolveLocale(new Request("http://example.test/tasks", { headers: { "accept-language": "en-US,ja;q=0.8" } }), { ...user, locale: null })).toBe("en");
    expect(resolveLocale(new Request("http://example.test/tasks"), { ...user, locale: null })).toBe("ja");
  });
});

describe("message bundles", () => {
  it("keeps Japanese and English message keys in sync", () => {
    expect(Object.keys(messagesByLocale.en).sort()).toEqual(Object.keys(messagesByLocale.ja).sort());
  });
});

describe("user locale repository", () => {
  it("updates the logged-in user's locale without changing unrelated users", () => {
    const db = new Database(":memory:");
    try {
      db.run("PRAGMA foreign_keys = ON");
      db.run(readFileSync("migrations/00001_initial.sql", "utf8"));
      db.run(readFileSync("migrations/00002_annotation_graph.sql", "utf8"));
      db.run(readFileSync("migrations/00003_graph_multi_types.sql", "utf8"));
      const now = new Date().toISOString();
      db.query(`INSERT INTO users (id, login_id, display_name, role, locale, password_hash, created_at, updated_at) VALUES ('user-1', 'user', 'User', 'annotator', 'ja', 'hash', ?, ?), ('user-2', 'other', 'Other', 'annotator', 'ja', 'hash', ?, ?)`).run(now, now, now, now);

      updateUserLocale("user-1", "en", db);

      expect(db.query<{ locale: string }, []>("SELECT locale FROM users WHERE id = 'user-1'").get()?.locale).toBe("en");
      expect(db.query<{ locale: string }, []>("SELECT locale FROM users WHERE id = 'user-2'").get()?.locale).toBe("ja");
    } finally {
      db.close();
    }
  });
});
