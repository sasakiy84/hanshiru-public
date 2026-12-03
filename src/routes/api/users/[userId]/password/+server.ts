import { isHttpError, json, type RequestHandler } from "@sveltejs/kit";
import { hashSessionToken, sessionCookieName } from "$lib/server/auth";
import { generatePassword, hashPassword } from "$lib/server/password";
import { replaceUserPassword } from "$lib/server/repositories/users";
import type { ErrorResponse } from "$lib/types/domain";

export const POST: RequestHandler = async ({
  locals,
  params,
  cookies,
  setHeaders,
}) => {
  setHeaders({ "cache-control": "no-store" });
  const user = locals.currentUser;
  if (user === null)
    return json(
      {
        error: {
          code: "unauthenticated",
          reason: locals.messages.signInRequired,
        },
      } satisfies ErrorResponse,
      { status: 401 },
    );
  const targetUserId = params.userId;
  if (targetUserId === undefined || targetUserId === "")
    return json(
      {
        error: { code: "invalid_route", reason: locals.messages.invalidRoute },
      } satisfies ErrorResponse,
      { status: 400 },
    );
  if (targetUserId !== user.id && user.role !== "admin")
    return json(
      {
        error: { code: "forbidden", reason: locals.messages.forbidden },
      } satisfies ErrorResponse,
      { status: 403 },
    );
  const token = cookies.get(sessionCookieName);
  const password = generatePassword();
  try {
    const identity = replaceUserPassword(
      targetUserId,
      await hashPassword(password),
      user,
      token === undefined ? null : hashSessionToken(token),
    );
    locals.activityEvent = {
      eventCode:
        targetUserId === user.id
          ? "account.password.regenerated"
          : "admin.user.password.regenerated",
      actor: user,
    };
    return json({ ...identity, password });
  } catch (caught) {
    if (!isHttpError(caught)) throw caught;
    const status = caught.status;
    return json(
      {
        error: {
          code: status === 404 ? "not_found" : "forbidden",
          reason:
            status === 404
              ? locals.messages.userNotFound
              : locals.messages.forbidden,
        },
      } satisfies ErrorResponse,
      { status },
    );
  }
};
