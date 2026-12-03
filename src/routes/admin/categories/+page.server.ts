import { requireAdmin } from "$lib/server/auth";
import {
  actionMessageFailure,
  readFormString,
  readFormStringList,
  readTrimmedFormString,
  requiredActionFailure,
} from "$lib/server/form-actions";
import { createCategory, createCategoryAlias } from "$lib/server/repositories";
import {
  CategorySettingsError,
  retrieveCategorySettings,
  saveCategorySettings,
} from "$lib/server/repositories/category-settings";
import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals }) => {
  requireAdmin(locals.currentUser);
  return retrieveCategorySettings();
};

export const actions: Actions = {
  create: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await request.formData();
    const name = readTrimmedFormString(form, "name");
    const colorMain = readFormString(form, "colorMain", "#0f766e");
    const descriptionMarkdown = readFormString(form, "descriptionMarkdown");
    if (name === "") return requiredActionFailure(locals.messages.required);
    createCategory({ name, colorMain, descriptionMarkdown }, user);
    return { ok: true };
  },
  save: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await request.formData();
    let payload: unknown;
    try {
      payload = JSON.parse(readFormString(form, "settings"));
    } catch {
      return actionMessageFailure(400, locals.messages.invalidCategorySettings);
    }
    try {
      saveCategorySettings(payload, user);
    } catch (caught) {
      if (!(caught instanceof CategorySettingsError)) throw caught;
      if (caught.code === "conflict")
        return actionMessageFailure(
          409,
          locals.messages.categorySettingsConflict,
        );
      return actionMessageFailure(
        400,
        caught.code === "duplicate"
          ? locals.messages.duplicateCategoryNames
          : locals.messages.invalidCategorySettings,
      );
    }
    return { ok: true };
  },
  createAlias: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await request.formData();
    const name = readTrimmedFormString(form, "name");
    const descriptionMarkdown = readFormString(form, "descriptionMarkdown");
    const categoryIds = readFormStringList(form, "categoryIds");
    if (name === "" || categoryIds.length === 0)
      return requiredActionFailure(locals.messages.required);
    createCategoryAlias({ name, descriptionMarkdown, categoryIds }, user);
    return { ok: true };
  },
};
