import { requireAdmin } from "$lib/server/auth";
import { readFormCheckbox, readFormInteger, readFormString, readFormStringList, readTrimmedFormString, requiredActionFailure } from "$lib/server/form-actions";
import { createCategory, createCategoryAlias, listCategories, listCategoryAliases, updateCategory, updateCategoryAlias } from "$lib/server/repositories";
import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals }) => {
  requireAdmin(locals.currentUser);
  return { categories: listCategories(), aliases: listCategoryAliases() };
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
  update: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await request.formData();
    const id = readFormString(form, "id");
    const name = readTrimmedFormString(form, "name");
    const colorMain = readFormString(form, "colorMain", "#0f766e");
    const descriptionMarkdown = readFormString(form, "descriptionMarkdown");
    const sortOrder = readFormInteger(form, "sortOrder");
    const isSelectable = readFormCheckbox(form, "isSelectable");
    if (id === "" || name === "" || sortOrder === null) return requiredActionFailure(locals.messages.required);
    updateCategory({ id, name, colorMain, descriptionMarkdown, sortOrder, isSelectable }, user);
    return { ok: true };
  },
  createAlias: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await request.formData();
    const name = readTrimmedFormString(form, "name");
    const descriptionMarkdown = readFormString(form, "descriptionMarkdown");
    const categoryIds = readFormStringList(form, "categoryIds");
    if (name === "" || categoryIds.length === 0) return requiredActionFailure(locals.messages.required);
    createCategoryAlias({ name, descriptionMarkdown, categoryIds }, user);
    return { ok: true };
  },
  updateAlias: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await request.formData();
    const id = readFormString(form, "id");
    const name = readTrimmedFormString(form, "name");
    const descriptionMarkdown = readFormString(form, "descriptionMarkdown");
    const categoryIds = readFormStringList(form, "categoryIds");
    const sortOrder = readFormInteger(form, "sortOrder");
    const isSelectable = readFormCheckbox(form, "isSelectable");
    if (id === "" || name === "" || categoryIds.length === 0 || sortOrder === null) return requiredActionFailure(locals.messages.required);
    updateCategoryAlias({ id, name, descriptionMarkdown, categoryIds, sortOrder, isSelectable }, user);
    return { ok: true };
  }
};
