import { requireAdmin } from "$lib/server/auth";
import { readFormString, readTrimmedFormString, requiredActionFailure } from "$lib/server/form-actions";
import { createImportSource, listImportSources } from "$lib/server/repositories";
import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals }) => {
  requireAdmin(locals.currentUser);
  return { sources: listImportSources() };
};

export const actions: Actions = {
  create: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await request.formData();
    const name = readTrimmedFormString(form, "name");
    const description = readFormString(form, "description");
    if (name === "") return requiredActionFailure(locals.messages.required);
    createImportSource({ name, parserType: "box_json", description }, user);
    return { ok: true };
  }
};
