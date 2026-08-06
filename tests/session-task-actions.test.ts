// Exercises non-admin login and task form actions through Request objects without starting an HTTP server.
import { isActionFailure } from "@sveltejs/kit";
import { describe, expect, it } from "vitest";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { actions as loginActions } from "../src/routes/login/+page.server";
import { actions as taskActions } from "../src/routes/tasks/+page.server";
import type { CurrentUser } from "../src/lib/types/domain";

const annotator: CurrentUser = { id: "ann-user", loginId: "ann", displayName: "Annotator", role: "annotator", locale: "ja" };

describe("session and task form actions", () => {
  it("returns the resolved locale message when login credentials are missing", async () => {
    const action = loginActions.login;
    if (action === undefined) throw new Error("login action is not defined");

    const result = await action({
      request: new Request("http://example.test/login", { method: "POST", body: new URLSearchParams({ loginId: "", password: "" }) }),
      cookies: {},
      locals: { currentUser: null, locale: "en", messages: messagesByLocale.en },
      params: {}
    } as Parameters<typeof action>[0]);

    if (!isActionFailure(result)) throw new Error("login action did not fail validation");
    expect(result.status).toBe(400);
    expect(result.data).toMatchObject({ message: messagesByLocale.en.required });
  });

  it("returns the resolved locale message when a submit request has no task id", async () => {
    const action = taskActions.submit;
    if (action === undefined) throw new Error("submit action is not defined");

    const result = await action({
      request: new Request("http://example.test/tasks", { method: "POST", body: new URLSearchParams({ taskId: "" }) }),
      locals: { currentUser: annotator, locale: "ja", messages: messagesByLocale.ja },
      params: {}
    } as Parameters<typeof action>[0]);

    if (!isActionFailure(result)) throw new Error("submit action did not fail validation");
    expect(result.status).toBe(400);
    expect(result.data).toMatchObject({ message: messagesByLocale.ja.required });
  });
});
