import { requireAdmin } from "$lib/server/auth";
import { readFormString, readTrimmedFormString, requiredActionFailure } from "$lib/server/form-actions";
import { hashPassword } from "$lib/server/password";
import { createUser, listAdminUsers, updateUserProfile } from "$lib/server/repositories";
import type { Actions, PageServerLoad } from "./$types";
import type { UserRole } from "$lib/types/domain";

export const load: PageServerLoad = async ({ locals }) => {
  const user = requireAdmin(locals.currentUser);
  return { users: listAdminUsers(user) };
};

export const actions: Actions = {
  create: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await request.formData();
    const loginId = readTrimmedFormString(form, "loginId");
    const displayName = readTrimmedFormString(form, "displayName");
    const role = readFormString(form, "role", "annotator");
    const password = readFormString(form, "password");
    if (loginId === "" || displayName === "" || password === "" || !isUserRole(role)) {
      return requiredActionFailure(locals.messages.required);
    }
    createUser({ loginId, displayName, role, passwordHash: await hashPassword(password) }, user);
    return { ok: true };
  },
  update: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await request.formData();
    const id = readFormString(form, "id");
    const displayName = readTrimmedFormString(form, "displayName");
    const role = readFormString(form, "role");
    if (id === "" || displayName === "" || !isUserRole(role)) {
      return requiredActionFailure(locals.messages.required);
    }
    updateUserProfile({ id, displayName, role }, user);
    return { ok: true };
  }
};

function isUserRole(value: string): value is UserRole {
  return value === "admin" || value === "annotator";
}
