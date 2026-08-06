import { requireAdmin } from "$lib/server/auth";
import { readFormCheckbox, readFormInteger, readFormString, readTrimmedFormString, requiredActionFailure } from "$lib/server/form-actions";
import { createGroupType, createGroupTypeCompositeColor, createRelationType, createRelationTypeCompositeColor, listGroupTypeCompositeColors, listGroupTypes, listRelationTypeCompositeColors, listRelationTypes, retrieveGroupTypeColorDefaults, retrieveRelationTypeColorDefaults, updateGroupType, updateGroupTypeColorDefaults, updateGroupTypeCompositeColor, updateRelationType, updateRelationTypeColorDefaults, updateRelationTypeCompositeColor } from "$lib/server/repositories";
import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals }) => {
  requireAdmin(locals.currentUser);
  return {
    relationTypes: listRelationTypes(),
    groupTypes: listGroupTypes(),
    relationTypeCompositeColors: listRelationTypeCompositeColors(),
    groupTypeCompositeColors: listGroupTypeCompositeColors(),
    relationTypeColorDefaults: retrieveRelationTypeColorDefaults(),
    groupTypeColorDefaults: retrieveGroupTypeColorDefaults()
  };
};

export const actions: Actions = {
  createRelationType: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await request.formData();
    const name = readTrimmedFormString(form, "name");
    const colorMain = readFormString(form, "colorMain", "#0f766e");
    const descriptionMarkdown = readFormString(form, "descriptionMarkdown");
    if (name === "") return requiredActionFailure(locals.messages.required);
    createRelationType({ name, colorMain, descriptionMarkdown }, user);
    return { ok: true };
  },
  updateRelationType: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await request.formData();
    const id = readFormString(form, "id");
    const name = readTrimmedFormString(form, "name");
    const colorMain = readFormString(form, "colorMain", "#0f766e");
    const descriptionMarkdown = readFormString(form, "descriptionMarkdown");
    const sortOrder = readFormInteger(form, "sortOrder");
    const isSelectable = readFormCheckbox(form, "isSelectable");
    if (id === "" || name === "" || sortOrder === null) return requiredActionFailure(locals.messages.required);
    updateRelationType({ id, name, colorMain, descriptionMarkdown, sortOrder, isSelectable }, user);
    return { ok: true };
  },
  createGroupType: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await request.formData();
    const name = readTrimmedFormString(form, "name");
    const colorMain = readFormString(form, "colorMain", "#2563eb");
    const descriptionMarkdown = readFormString(form, "descriptionMarkdown");
    if (name === "") return requiredActionFailure(locals.messages.required);
    createGroupType({ name, colorMain, descriptionMarkdown }, user);
    return { ok: true };
  },
  updateGroupType: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await request.formData();
    const id = readFormString(form, "id");
    const name = readTrimmedFormString(form, "name");
    const colorMain = readFormString(form, "colorMain", "#2563eb");
    const descriptionMarkdown = readFormString(form, "descriptionMarkdown");
    const sortOrder = readFormInteger(form, "sortOrder");
    const isSelectable = readFormCheckbox(form, "isSelectable");
    if (id === "" || name === "" || sortOrder === null) return requiredActionFailure(locals.messages.required);
    updateGroupType({ id, name, colorMain, descriptionMarkdown, sortOrder, isSelectable }, user);
    return { ok: true };
  },
  updateRelationTypeColorDefaults: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await request.formData();
    updateRelationTypeColorDefaults({ untypedColorMain: readFormString(form, "untypedColorMain", "#64748b"), unmatchedCompositeColorMain: readFormString(form, "unmatchedCompositeColorMain", "#475569") }, user);
    return { ok: true };
  },
  updateGroupTypeColorDefaults: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await request.formData();
    updateGroupTypeColorDefaults({ untypedColorMain: readFormString(form, "untypedColorMain", "#64748b"), unmatchedCompositeColorMain: readFormString(form, "unmatchedCompositeColorMain", "#475569") }, user);
    return { ok: true };
  },
  createRelationTypeCompositeColor: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await request.formData();
    createRelationTypeCompositeColor({ typeIds: readFormStringList(form, "typeIds"), colorMain: readFormString(form, "colorMain", "#475569") }, user);
    return { ok: true };
  },
  updateRelationTypeCompositeColor: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await request.formData();
    const id = readFormString(form, "id");
    const sortOrder = readFormInteger(form, "sortOrder");
    if (id === "" || sortOrder === null) return requiredActionFailure(locals.messages.required);
    updateRelationTypeCompositeColor({ id, typeIds: readFormStringList(form, "typeIds"), colorMain: readFormString(form, "colorMain", "#475569"), sortOrder }, user);
    return { ok: true };
  },
  createGroupTypeCompositeColor: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await request.formData();
    createGroupTypeCompositeColor({ typeIds: readFormStringList(form, "typeIds"), colorMain: readFormString(form, "colorMain", "#475569") }, user);
    return { ok: true };
  },
  updateGroupTypeCompositeColor: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await request.formData();
    const id = readFormString(form, "id");
    const sortOrder = readFormInteger(form, "sortOrder");
    if (id === "" || sortOrder === null) return requiredActionFailure(locals.messages.required);
    updateGroupTypeCompositeColor({ id, typeIds: readFormStringList(form, "typeIds"), colorMain: readFormString(form, "colorMain", "#475569"), sortOrder }, user);
    return { ok: true };
  }
};

function readFormStringList(form: FormData, key: string): string[] {
  return form.getAll(key).map((value: FormDataEntryValue): string => typeof value === "string" ? value : "");
}
