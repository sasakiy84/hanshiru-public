// Exercises admin category form actions through Request objects without starting an HTTP server.
import { isActionFailure } from "@sveltejs/kit";
import { describe, expect, it } from "vitest";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { actions } from "../src/routes/admin/categories/+page.server";
import type { Locale } from "../src/lib/i18n/locales";
import type { CurrentUser } from "../src/lib/types/domain";

const admin: CurrentUser = { id: "admin-user", loginId: "admin", displayName: "Admin", role: "admin", locale: "ja" };

describe("admin category form actions", () => {
  it("returns the resolved locale message when required category fields are missing", async () => {
    const jaCreate = await runCategoryAction("create", "ja", { name: "", colorMain: "#0f766e" });
    const enUpdateAlias = await runCategoryAction("updateAlias", "en", { id: "alias-1", name: "Alias", sortOrder: "1" });

    if (!isActionFailure(jaCreate) || !isActionFailure(enUpdateAlias)) throw new Error("category action did not fail validation");
    expect(jaCreate.status).toBe(400);
    expect(jaCreate.data).toMatchObject({ message: messagesByLocale.ja.required });
    expect(enUpdateAlias.status).toBe(400);
    expect(enUpdateAlias.data).toMatchObject({ message: messagesByLocale.en.required });
  });
});

type AdminCategoryActionName = "create" | "update" | "createAlias" | "updateAlias";

async function runCategoryAction(name: AdminCategoryActionName, locale: Locale, form: Record<string, string>): Promise<unknown> {
  // SvelteKit action を Request/FormData だけで呼び、ブラウザなしでカテゴリ作成の副作用を検証する。
  const action = actions[name];
  if (action === undefined) throw new Error(`${name} action is not defined`);
  return await action({
    request: new Request("http://example.test/admin/categories", { method: "POST", body: new URLSearchParams(form) }),
    locals: { currentUser: admin, locale, messages: messagesByLocale[locale] },
    params: {}
  } as Parameters<typeof action>[0]);
}
