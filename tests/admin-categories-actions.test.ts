// Exercises admin category form actions through Request objects without starting an HTTP server.
import { isActionFailure } from "@sveltejs/kit";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { actions } from "../src/routes/admin/categories/+page.server";
import type { Locale } from "../src/lib/i18n/locales";
import type { CurrentUser } from "../src/lib/types/domain";
import {
  createMigratedTestDatabase,
  type MigratedTestDatabase,
} from "./helpers/test-database";
import { seedDefaultCategories } from "../scripts/seed-categories";
import { retrieveCategorySettings } from "../src/lib/server/repositories/category-settings";
import { createCategorySettingsDraft } from "../src/lib/category-settings";

const admin: CurrentUser = {
  id: "admin-user",
  loginId: "admin",
  displayName: "Admin",
  role: "admin",
  locale: "ja",
};
let database: MigratedTestDatabase;
beforeEach(() => {
  database = createMigratedTestDatabase("category-actions-");
  seedDefaultCategories(database.db);
});
afterEach(() => database.cleanup());

describe("admin category form actions", () => {
  it("returns the resolved locale message when required category fields are missing", async () => {
    const jaCreate = await runCategoryAction("create", "ja", {
      name: "",
      colorMain: "#0f766e",
    });
    const enUpdateAlias = await runCategoryAction("save", "en", {
      settings: "{",
    });

    if (!isActionFailure(jaCreate) || !isActionFailure(enUpdateAlias))
      throw new Error("category action did not fail validation");
    expect(jaCreate.status).toBe(400);
    expect(jaCreate.data).toMatchObject({
      message: messagesByLocale.ja.required,
    });
    expect(enUpdateAlias.status).toBe(400);
    expect(enUpdateAlias.data).toMatchObject({
      message: messagesByLocale.en.invalidCategorySettings,
    });
  });

  it("returns 400 for malformed fields and 409 for stale bulk updates", async () => {
    const current = retrieveCategorySettings(database.db);
    const draft = createCategorySettingsDraft(
      current.categories,
      current.aliases,
    );
    const invalid = await runCategoryAction("save", "ja", {
      settings: JSON.stringify({
        ...draft,
        baseFingerprint: current.fingerprint,
        categories: [{ id: "missing" }],
      }),
    });
    if (!isActionFailure(invalid))
      throw new Error("Expected invalid input failure");
    expect(invalid.status).toBe(400);
    expect(retrieveCategorySettings(database.db)).toEqual(current);
    database.db
      .query(
        "UPDATE annotation_categories SET description_markdown = 'new' WHERE id = 'cat-title'",
      )
      .run();
    const conflict = await runCategoryAction("save", "ja", {
      settings: JSON.stringify({
        ...draft,
        baseFingerprint: current.fingerprint,
      }),
    });
    if (!isActionFailure(conflict))
      throw new Error("Expected conflict failure");
    expect(conflict.status).toBe(409);
    expect(conflict.data).toMatchObject({
      message: messagesByLocale.ja.categorySettingsConflict,
    });
  });
});

type AdminCategoryActionName = "create" | "save" | "createAlias";

async function runCategoryAction(
  name: AdminCategoryActionName,
  locale: Locale,
  form: Record<string, string>,
): Promise<unknown> {
  // SvelteKit action を Request/FormData だけで呼び、ブラウザなしでカテゴリ作成の副作用を検証する。
  const action = actions[name];
  if (action === undefined) throw new Error(`${name} action is not defined`);
  return await action({
    request: new Request("http://example.test/admin/categories", {
      method: "POST",
      body: new URLSearchParams(form),
    }),
    locals: { currentUser: admin, locale, messages: messagesByLocale[locale] },
    params: {},
  } as Parameters<typeof action>[0]);
}
