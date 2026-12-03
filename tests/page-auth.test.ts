import { isRedirect } from "@sveltejs/kit";
import { describe, expect, it } from "vitest";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { enforceRouteAuthentication } from "../src/hooks.server";
import type { CurrentUser } from "../src/lib/types/domain";

const user: CurrentUser = {
  id: "user",
  loginId: "user",
  displayName: "User",
  role: "annotator",
  locale: "ja"
};

describe("page authentication guard", () => {
  it.each(["/", "/account", "/documents/[documentFolder]", "/documents/[documentFolder]/[pageFileName]"])(
    "redirects an anonymous page request for %s to login",
    (routeId) => {
      let caught: unknown;
      try {
        enforceRouteAuthentication(routeId, null, messagesByLocale.ja);
      } catch (error) {
        caught = error;
      }

      expect(isRedirect(caught)).toBe(true);
      if (!isRedirect(caught)) throw caught;
      expect(caught.status).toBe(303);
      expect(caught.location).toBe("/login");
    }
  );

  it("keeps login, locale updates, and unmatched static requests public", () => {
    expect(enforceRouteAuthentication("/login", null, messagesByLocale.ja)).toBeNull();
    expect(enforceRouteAuthentication("/api/locale", null, messagesByLocale.ja)).toBeNull();
    expect(enforceRouteAuthentication(null, null, messagesByLocale.ja)).toBeNull();
  });

  it.each(["/api/tasks/[taskId]/pages/[taskPageId]/annotations", "/api/admin/users", "/api/users/[userId]/password", "/documents/[documentFolder]/[pageFileName]/preview"])(
    "returns the shared 401 envelope for an anonymous JSON request to %s",
    async (routeId) => {
      const response = enforceRouteAuthentication(routeId, null, messagesByLocale.en);

      expect(response?.status).toBe(401);
      await expect(response?.json()).resolves.toEqual({
        error: {
          code: "unauthenticated",
          reason: messagesByLocale.en.signInRequired
        }
      });
    }
  );

  it("returns an empty 401 response for an anonymous protected image request", async () => {
    const response = enforceRouteAuthentication(
      "/media/documents/[documentFolder]/[pageFileName]",
      null,
      messagesByLocale.en,
    );

    expect(response?.status).toBe(401);
    await expect(response?.text()).resolves.toBe("");
  });

  it("allows an authenticated request to every matched application route", () => {
    expect(enforceRouteAuthentication("/documents/[documentFolder]/[pageFileName]", user, messagesByLocale.ja)).toBeNull();
    expect(enforceRouteAuthentication("/api/tasks/[taskId]/pages/[taskPageId]/annotations", user, messagesByLocale.ja)).toBeNull();
  });
});
