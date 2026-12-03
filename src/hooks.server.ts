import { resolve as resolvePath } from "$app/paths";
import { error, json, redirect, type Handle } from "@sveltejs/kit";
import { retrieveCurrentUserFromCookie } from "$lib/server/auth";
import type { MessageBundle } from "$lib/i18n/messages";
import { getMessages, resolveLocale } from "$lib/i18n/server";
import { actorCanRecordMutation, resolveMutationActivity } from "$lib/server/activity-events";
import { recordActivityLog } from "$lib/server/repositories/activity-logs";
import type { CurrentUser, ErrorResponse } from "$lib/types/domain";

const mutationMethods = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export const handle: Handle = async ({ event, resolve }) => {
  event.locals.currentUser = retrieveCurrentUserFromCookie(event.cookies);
  event.locals.locale = resolveLocale(event.request, event.locals.currentUser);
  event.locals.messages = getMessages(event.locals.locale);

  const authenticationResponse = enforceRouteAuthentication(event.route.id, event.locals.currentUser, event.locals.messages);
  if (authenticationResponse !== null) return authenticationResponse;

  if (mutationMethods.has(event.request.method)) {
    assertSameOriginMutation(event.request);
  }

  const requestActor = event.locals.currentUser;
  const response = await resolve(event, {
    transformPageChunk: ({ html }) => html.replace("%lang%", event.locals.locale)
  });

  if (response.status < 400) {
    const marker = event.locals.activityEvent;
    const definition = marker === undefined
      ? resolveMutationActivity(event.route.id, event.request.method, event.url.search)
      : null;
    const actor = marker?.actor ?? (definition !== null && actorCanRecordMutation(requestActor, definition) ? requestActor : null);
    const eventCode = marker?.eventCode ?? definition?.eventCode ?? null;
    if (actor !== null && eventCode !== null) {
      try {
        recordActivityLog(actor, {
          eventCode,
          httpMethod: mutationMethods.has(event.request.method) ? event.request.method as "POST" | "PUT" | "PATCH" | "DELETE" : null,
          routeId: event.route.id,
          path: event.url.pathname,
          sourcePath: null,
          taskId: event.params.taskId ?? null,
          taskPageId: event.params.taskPageId ?? null
        });
      } catch {
        console.error("Failed to record a successful user activity event.");
      }
    }
  }

  return response;
};

export function enforceRouteAuthentication(routeId: string | null, currentUser: CurrentUser | null, messages: MessageBundle): Response | null {
  // Login、locale変更、publicなapp asset以外はhookで先に認証し、page loadが保護前にDBを読まないようにする。
  if (currentUser !== null || routeId === null || routeId === "/login" || routeId === "/api/locale") return null;
  if (routeId === "/media/documents/[documentFolder]/[pageFileName]") {
    return new Response(null, { status: 401, headers: { "cache-control": "no-store" } });
  }
  if (routeId.startsWith("/api/") || routeId === "/documents/[documentFolder]/[pageFileName]/preview") {
    return json({ error: { code: "unauthenticated", reason: messages.signInRequired } } satisfies ErrorResponse, { status: 401 });
  }
  throw redirect(303, resolvePath("/login"));
}

export function assertSameOriginMutation(request: Request): void {
  // 状態変更 request は same-origin だけを許可し、外部 site からの form/POST をまとめて拒否する。
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  const referer = request.headers.get("referer");
  if (origin === null && referer === null) {
    throw error(403, { message: "Mutation requests must include Origin or Referer." });
  }
  if (origin !== null && origin !== url.origin) {
    throw error(403, { message: "Cross-origin mutation is not allowed." });
  }
  if (origin === null && referer !== null) {
    let refererOrigin: string;
    try {
      refererOrigin = new URL(referer).origin;
    } catch {
      throw error(403, { message: "Mutation Referer is invalid." });
    }
    if (refererOrigin !== url.origin) {
      throw error(403, { message: "Cross-origin mutation is not allowed." });
    }
  }
}
