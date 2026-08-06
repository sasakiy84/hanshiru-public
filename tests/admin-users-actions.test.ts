// Exercises admin user form actions through Request objects without starting an HTTP server.
import { isActionFailure } from "@sveltejs/kit";
import { describe, expect, it } from "vitest";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { actions } from "../src/routes/admin/users/+page.server";
import type { Locale } from "../src/lib/i18n/locales";
import type { CurrentUser } from "../src/lib/types/domain";

const admin: CurrentUser = { id: "admin-user", loginId: "admin", displayName: "Admin", role: "admin", locale: "ja" };

describe("admin user form actions", () => {
  it("returns the resolved locale message when required user fields are missing", async () => {
    const jaCreate = await runUserAction("create", "ja", { loginId: "", displayName: "", role: "annotator", password: "" });
    const enUpdate = await runUserAction("update", "en", { id: "", displayName: "", role: "not-a-role" });

    if (!isActionFailure(jaCreate) || !isActionFailure(enUpdate)) throw new Error("user action did not fail validation");
    expect(jaCreate.status).toBe(400);
    expect(jaCreate.data).toMatchObject({ message: messagesByLocale.ja.required });
    expect(enUpdate.status).toBe(400);
    expect(enUpdate.data).toMatchObject({ message: messagesByLocale.en.required });
  });
});

type AdminUserActionName = "create" | "update";

async function runUserAction(name: AdminUserActionName, locale: Locale, form: Record<string, string>): Promise<unknown> {
  // user 作成 action を直接呼び、DB 更新と validation の結果だけを確認する。
  const action = actions[name];
  if (action === undefined) throw new Error(`${name} action is not defined`);
  return await action({
    request: new Request("http://example.test/admin/users", { method: "POST", body: new URLSearchParams(form) }),
    locals: { currentUser: admin, locale, messages: messagesByLocale[locale] },
    params: {}
  } as Parameters<typeof action>[0]);
}
