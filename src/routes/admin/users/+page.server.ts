import { requireAdmin } from "$lib/server/auth";
import { readFormString, readTrimmedFormString, requiredActionFailure } from "$lib/server/form-actions";
import { listAdminUsers, updateUserProfile } from "$lib/server/repositories";
import type { Actions, PageServerLoad } from "./$types";
import type { UserRole } from "$lib/types/domain";

export const load: PageServerLoad = async ({ locals }) => {
  const user = requireAdmin(locals.currentUser);
  return { users: listAdminUsers(user) };
};

export const actions: Actions = {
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
