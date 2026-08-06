import { requireAdmin } from "$lib/server/auth";
import { actionMessageFailure, readFormString } from "$lib/server/form-actions";
import { loadMetadataDocuments } from "$lib/server/metadata-import";
import { protectedDocumentImageBaseUrl } from "$lib/server/dataset-files";
import { importMetadataDocuments, retrieveImageBaseUrl, retrieveSetting, upsertSetting } from "$lib/server/repositories";
import { validateVlmRelationBaseUrl } from "$lib/server/vlm/openai-compatible";
import type { Locale } from "$lib/i18n/locales";
import type { Actions, PageServerLoad } from "./$types";

const settingKeys = ["metadata_base_url", "image_base_url", "image_path_template", "annotation_import_base_url", "vlm_relation_base_url", "vlm_relation_model", "vlm_relation_timeout_ms", "vlm_relation_image_fetch_timeout_ms", "vlm_relation_image_max_bytes"] as const;
const settingDefaults = {
  metadata_base_url: "",
  image_base_url: protectedDocumentImageBaseUrl,
  image_path_template: "{documentFolder}/{pageFileName}",
  annotation_import_base_url: "",
  vlm_relation_base_url: "",
  vlm_relation_model: "google/gemma-4-12B-it",
  vlm_relation_timeout_ms: "30000",
  vlm_relation_image_fetch_timeout_ms: "10000",
  vlm_relation_image_max_bytes: "10485760"
} satisfies Record<(typeof settingKeys)[number], string>;
const maximumTimeoutMs = 120_000;
const maximumImageMaxBytes = 50 * 1024 * 1024;

export const load: PageServerLoad = async ({ locals }) => {
  requireAdmin(locals.currentUser);
  return {
    settings: Object.fromEntries(settingKeys.map((key) => [key, key === "image_base_url" ? retrieveImageBaseUrl() : retrieveSetting(key, settingDefaults[key])]))
  };
};

export const actions: Actions = {
  save: async ({ request, locals }) => {
    const user = requireAdmin(locals.currentUser);
    const form = await request.formData();
    const vlmBaseUrl = readFormString(form, "vlm_relation_base_url").trim();
    if (vlmBaseUrl !== "" && !validateVlmRelationBaseUrl(vlmBaseUrl)) {
      return actionMessageFailure(400, locals.messages.invalidVlmRelationBaseUrl);
    }
    const vlmTimeoutMs = readFormString(form, "vlm_relation_timeout_ms").trim();
    const imageFetchTimeoutMs = readFormString(form, "vlm_relation_image_fetch_timeout_ms").trim();
    const imageMaxBytes = readFormString(form, "vlm_relation_image_max_bytes").trim();
    if (!isPositiveIntegerInRange(vlmTimeoutMs, maximumTimeoutMs) || !isPositiveIntegerInRange(imageFetchTimeoutMs, maximumTimeoutMs) || !isPositiveIntegerInRange(imageMaxBytes, maximumImageMaxBytes)) {
      return actionMessageFailure(400, locals.messages.invalidVlmRelationLimit);
    }
    for (const key of settingKeys) upsertSetting(key, key === "vlm_relation_base_url" ? vlmBaseUrl : readFormString(form, key), user);
    return { ok: true };
  },
  importMetadata: async ({ locals }) => {
    const user = requireAdmin(locals.currentUser);
    const metadataBaseUrl = retrieveSetting("metadata_base_url", "");
    if (metadataBaseUrl.trim() === "") {
      return actionMessageFailure(400, locals.messages.metadataBaseUrlRequired);
    }
    const documents = await loadMetadataDocuments(metadataBaseUrl);
    const result = importMetadataDocuments(documents, user);
    return { ok: true, message: formatMetadataImportResult(locals.locale, result.documentCount, result.pageCount) };
  }
};
function isPositiveIntegerInRange(value: string, maximum: number): boolean {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= maximum;
}

function formatMetadataImportResult(locale: Locale, documentCount: number, pageCount: number): string {
  if (locale === "en") return `Imported ${documentCount} documents and ${pageCount} pages.`;
  return `${documentCount}件の文書と${pageCount}ページを取り込みました。`;
}
