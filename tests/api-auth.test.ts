import { describe, expect, it } from "vitest";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { POST } from "../src/routes/api/tasks/[taskId]/pages/[taskPageId]/annotations/+server";

describe("JSON API authentication", () => {
  it("returns the shared 401 envelope before parsing an annotation save", async () => {
    const response = await POST({
      request: new Request("http://example.test/api/tasks/task/pages/page/annotations", { method: "POST", headers: { "content-type": "application/json" }, body: "{" }),
      locals: { currentUser: null, locale: "en", messages: messagesByLocale.en },
      params: { taskId: "task", taskPageId: "page" }
    } as Parameters<typeof POST>[0]) as Response;
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: { code: "unauthenticated", reason: messagesByLocale.en.signInRequired } });
  });
});
