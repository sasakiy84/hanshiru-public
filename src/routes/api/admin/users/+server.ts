import { isHttpError, json, type RequestHandler } from "@sveltejs/kit";
import { isRecord, hasOnlyKeys } from "$lib/annotation/annotation-payload";
import { generatePassword, hashPassword } from "$lib/server/password";
import { createUser } from "$lib/server/repositories/users";
import type { ErrorResponse } from "$lib/types/domain";

export const POST: RequestHandler = async ({ request, locals, setHeaders }) => {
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
  if (user.role !== "admin")
    return json(
      {
        error: { code: "forbidden", reason: locals.messages.forbidden },
      } satisfies ErrorResponse,
      { status: 403 },
    );
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return json(
      {
        error: {
          code: "malformed_json",
          reason: locals.messages.invalidPayload,
        },
      } satisfies ErrorResponse,
      { status: 400 },
    );
  }
  if (
    !isRecord(payload) ||
    !hasOnlyKeys(payload, ["loginId", "displayName", "role"]) ||
    typeof payload.loginId !== "string" ||
    payload.loginId.trim() === "" ||
    typeof payload.displayName !== "string" ||
    payload.displayName.trim() === "" ||
    (payload.role !== "admin" && payload.role !== "annotator")
  )
    return json(
      {
        error: { code: "invalid_user", reason: locals.messages.required },
      } satisfies ErrorResponse,
      { status: 400 },
    );
  const password = generatePassword();
  try {
    const loginId = payload.loginId.trim();
    const userId = createUser(
      {
        loginId,
        displayName: payload.displayName.trim(),
        role: payload.role,
        passwordHash: await hashPassword(password),
      },
      user,
    );
    locals.activityEvent = { eventCode: "admin.user.created", actor: user };
    return json({ userId, loginId, password }, { status: 201 });
  } catch (caught) {
    if (!isHttpError(caught)) throw caught;
    const status = caught.status;
    return json(
      {
        error: {
          code:
            status === 409
              ? "login_id_exists"
              : status === 403
                ? "forbidden"
                : "invalid_user",
          reason:
            status === 409
              ? locals.messages.loginIdExists
              : status === 403
                ? locals.messages.forbidden
                : locals.messages.required,
        },
      } satisfies ErrorResponse,
      { status },
    );
  }
};
