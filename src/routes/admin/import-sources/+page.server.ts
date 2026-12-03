import { fail, isHttpError } from "@sveltejs/kit";
import { requireAdmin } from "$lib/server/auth";
import { readTrimmedFormString } from "$lib/server/form-actions";
import { validateCandidateDirectory } from "$lib/server/annotation-candidate-files";
import {
  listImportSources,
  retrieveSetting,
  upsertSetting,
} from "$lib/server/repositories";
import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals }) => {
  requireAdmin(locals.currentUser);
  const annotationRootDirectory = retrieveSetting(
    "annotation_root_directory",
    "",
  );
  let directoryUnavailable = false;
  if (annotationRootDirectory !== "") {
    try {
      validateCandidateDirectory(annotationRootDirectory);
    } catch {
      directoryUnavailable = true;
    }
  }
  return {
    annotationRootDirectory,
    directoryUnavailable,
    sources: listImportSources().map(({ id, name }) => ({ id, name })),
  };
};

export const actions: Actions = {
  save: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await request.formData();
    const directory = readTrimmedFormString(form, "annotationRootDirectory");
    try {
      const root =
        directory === "" ? "" : validateCandidateDirectory(directory);
      upsertSetting("annotation_root_directory", root, user);
      return { ok: true, message: locals.messages.saveSucceeded };
    } catch (caught) {
      if (!isHttpError(caught)) throw caught;
      return fail(caught.status, {
        message: locals.messages.invalidCandidateDirectory,
      });
    }
  },
};
