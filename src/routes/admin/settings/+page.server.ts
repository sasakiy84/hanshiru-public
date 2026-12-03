import { realpathSync, statSync } from "node:fs";
import type { ActionFailure } from "@sveltejs/kit";
import type { MessageBundle } from "$lib/i18n/messages";
import type { ActionMessageFailure } from "$lib/server/form-actions";
import { requireAdmin } from "$lib/server/auth";
import { actionMessageFailure, readFormString } from "$lib/server/form-actions";
import { loadMetadataDocuments } from "$lib/server/metadata-import";
import { MetadataImportError, MetadataImportConflictError } from "$lib/server/metadata-errors";
import { protectedDocumentImageBaseUrl } from "$lib/server/dataset-files";
import { importMetadataDocuments, previewMetadataImport, retrieveImageBaseUrl, retrieveImageRootDirectory, retrieveSetting, upsertSetting } from "$lib/server/repositories";
import { validateVlmBaseUrl } from "$lib/server/vlm/openai-compatible";
import { vlmSettingDefaults, maximumVlmTimeoutMs, maximumVlmImageBytes, parseVlmLimit } from "$lib/server/vlm/settings";
import type { Locale } from "$lib/i18n/locales";
import type { Actions, PageServerLoad } from "./$types";

const settingKeys = ["image_root_directory", "metadata_base_url", "image_base_url", "image_path_template", "vlm_relation_base_url", "vlm_relation_model", "vlm_relation_timeout_ms", "vlm_relation_image_fetch_timeout_ms", "vlm_relation_image_max_bytes"] as const;
const settingDefaults = {
  image_root_directory: "",
  metadata_base_url: "",
  image_base_url: protectedDocumentImageBaseUrl,
  image_path_template: "{documentFolder}/{pageFileName}",
  ...vlmSettingDefaults
} satisfies Record<(typeof settingKeys)[number], string>;

export const load: PageServerLoad = async ({ locals }) => {
  requireAdmin(locals.currentUser);
  return {
    settings: Object.fromEntries(settingKeys.map((key) => [key, key === "image_root_directory" ? retrieveImageRootDirectory() : key === "image_base_url" ? retrieveImageBaseUrl() : retrieveSetting(key, settingDefaults[key])]))
  };
};

export const actions: Actions = {
  save: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await request.formData();
    let imageRootDirectory = readFormString(form, "image_root_directory").trim();
    if (imageRootDirectory !== "") {
      try {
        imageRootDirectory = realpathSync(imageRootDirectory);
        if (!statSync(imageRootDirectory).isDirectory()) throw new Error("Not a directory");
      } catch { return actionMessageFailure(400, locals.messages.invalidImageRootDirectory); }
    }
    const imageBaseUrl = readFormString(form, "image_base_url").trim().replace(/\/$/, "");
    if (imageBaseUrl === "" || imageBaseUrl === "/datasets/images") return actionMessageFailure(400, locals.messages.invalidImageBaseUrl);
    const vlmBaseUrl = readFormString(form, "vlm_relation_base_url").trim();
    if (vlmBaseUrl !== "" && !validateVlmBaseUrl(vlmBaseUrl)) {
      return actionMessageFailure(400, locals.messages.invalidVlmRelationBaseUrl);
    }
    const vlmTimeoutMs = readFormString(form, "vlm_relation_timeout_ms").trim();
    const imageFetchTimeoutMs = readFormString(form, "vlm_relation_image_fetch_timeout_ms").trim();
    const imageMaxBytes = readFormString(form, "vlm_relation_image_max_bytes").trim();
    if (parseVlmLimit(vlmTimeoutMs, maximumVlmTimeoutMs) === null || parseVlmLimit(imageFetchTimeoutMs, maximumVlmTimeoutMs) === null || parseVlmLimit(imageMaxBytes, maximumVlmImageBytes) === null) {
      return actionMessageFailure(400, locals.messages.invalidVlmRelationLimit);
    }
    for (const key of settingKeys) upsertSetting(key, key === "image_root_directory" ? imageRootDirectory : key === "vlm_relation_base_url" ? vlmBaseUrl : key === "image_base_url" ? imageBaseUrl : readFormString(form, key), user);
    return { ok: true };
  },
  previewMetadata: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await readMetadataForm(request);
    if (form === null) return actionMessageFailure(400, locals.messages.invalidPayload);
    const source = form.get("metadata_base_url");
    if (typeof source !== "string" || source.trim() === "") return actionMessageFailure(400, locals.messages.metadataBaseUrlRequired);
    try {
      const documents = await loadMetadataDocuments(source.trim());
      return { preview: previewMetadataImport(documents, user), source: source.trim() };
    } catch (caught) { return metadataActionFailure(caught, locals.messages); }
  },
  importMetadata: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await readMetadataForm(request);
    if (form === null) return actionMessageFailure(400, locals.messages.invalidPayload);
    const source = form.get("metadata_base_url");
    const fingerprint = form.get("previewFingerprint");
    if (typeof fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(fingerprint)) return actionMessageFailure(400, locals.messages.metadataConfirmationRequired);
    if (typeof source !== "string" || source.trim() === "") return actionMessageFailure(400, locals.messages.metadataBaseUrlRequired);
    try {
      const documents = await loadMetadataDocuments(source.trim());
      const result = importMetadataDocuments(documents, user, undefined, fingerprint);
      return { ok: true, message: formatMetadataImportResult(locals.locale, result.documentCount, result.pageCount) };
    } catch (caught) { return metadataActionFailure(caught, locals.messages); }
  }

};
function formatMetadataImportResult(locale: Locale, documentCount: number, pageCount: number): string {
  if (locale === "en") return `Imported ${documentCount} documents and ${pageCount} pages.`;
  return `${documentCount}件の文書と${pageCount}ページを取り込みました。`;
}

async function readMetadataForm(request: Request): Promise<FormData | null> {
  try { return await request.formData(); } catch { return null; }
}
function metadataActionFailure(caught: unknown, messages: MessageBundle): ActionFailure<ActionMessageFailure> {
  if (caught instanceof MetadataImportConflictError) return actionMessageFailure(409, messages.metadataImportChanged);
  if (!(caught instanceof MetadataImportError)) throw caught;
  const message = caught.code === "invalid_json" ? messages.metadataImportInvalidJson : caught.code === "invalid_format" ? messages.metadataImportInvalidFormat : messages.metadataImportUnavailable;
  return actionMessageFailure(caught.code === "unavailable" ? 503 : 400, message.replace("{file}", caught.fileName));
}
