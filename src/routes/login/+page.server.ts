import { resolve } from "$app/paths";
import { redirect } from "@sveltejs/kit";
import { clearSession, loginWithPassword, setSessionCookie } from "$lib/server/auth";
import { actionMessageFailure, readFormString, readTrimmedFormString, requiredActionFailure } from "$lib/server/form-actions";
import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals }) => {
  if (locals.currentUser !== null) {
    throw redirect(303, resolve("/tasks"));
  }
  return {};
};

export const actions: Actions = {
  login: async ({ request, cookies, locals }) => {
    const form = await request.formData();
    const loginId = readTrimmedFormString(form, "loginId");
    const password = readFormString(form, "password");
    if (loginId === "" || password === "") {
      return requiredActionFailure(locals.messages.required);
    }

    const result = await loginWithPassword(loginId, password);
    if (result === null) {
      return actionMessageFailure(400, locals.messages.invalidLogin);
    }

    setSessionCookie(cookies, result.token);
    locals.activityEvent = { eventCode: "session.login", actor: result.user };
    throw redirect(303, resolve("/tasks"));
  },
  logout: async ({ cookies }) => {
    clearSession(cookies);
    throw redirect(303, resolve("/login"));
  }
};
