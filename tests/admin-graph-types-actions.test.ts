// Exercises admin graph type form actions through Request objects without starting an HTTP server.
import { isActionFailure } from "@sveltejs/kit";
import { describe, expect, it } from "vitest";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { actions } from "../src/routes/admin/graph-types/+page.server";
import type { Locale } from "../src/lib/i18n/locales";
import type { CurrentUser } from "../src/lib/types/domain";

const admin: CurrentUser = { id: "admin-user", loginId: "admin", displayName: "Admin", role: "admin", locale: "ja" };

describe("admin graph type form actions", () => {
  it("returns the resolved locale message when required graph type fields are missing", async () => {
    const jaCreate = await runGraphTypeAction("createRelationType", "ja", { name: "", colorMain: "#0f766e" });
    const enUpdate = await runGraphTypeAction("updateGroupType", "en", { id: "group-type-1", name: "", sortOrder: "1" });

    if (!isActionFailure(jaCreate) || !isActionFailure(enUpdate)) throw new Error("graph type action did not fail validation");
    expect(jaCreate.status).toBe(400);
    expect(jaCreate.data).toMatchObject({ message: messagesByLocale.ja.required });
    expect(enUpdate.status).toBe(400);
    expect(enUpdate.data).toMatchObject({ message: messagesByLocale.en.required });
  });
});

type AdminGraphTypeActionName = "createRelationType" | "updateRelationType" | "createGroupType" | "updateGroupType";

async function runGraphTypeAction(name: AdminGraphTypeActionName, locale: Locale, form: Record<string, string>): Promise<unknown> {
  // graph type の action を直接呼び、relation/group のどちらでも同じ形式で検証できるようにする。
  const action = actions[name];
  if (action === undefined) throw new Error(`${name} action is not defined`);
  return await action({
    request: new Request("http://example.test/admin/graph-types", { method: "POST", body: new URLSearchParams(form) }),
    locals: { currentUser: admin, locale, messages: messagesByLocale[locale] },
    params: {}
  } as Parameters<typeof action>[0]);
}
