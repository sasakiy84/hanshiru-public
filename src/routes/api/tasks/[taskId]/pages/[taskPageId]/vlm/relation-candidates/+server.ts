import { isHttpError, json, type RequestHandler } from "@sveltejs/kit";
import { normalizeBoxesForSave } from "$lib/annotation/geometry";
import { buildVlmRelationImage } from "$lib/server/vlm/relation-image";
import { buildVlmRelationPrompt } from "$lib/server/vlm/relation-prompt";
import { createOpenAiCompatibleVlmRelationProvider, validateVlmRelationBaseUrl } from "$lib/server/vlm/openai-compatible";
import { buildImageUrl, listCategories, listRelationTypes, retrieveEditableTaskPageForAccess, retrieveSetting } from "$lib/server/repositories";
import type { AnnotationBox, AnnotationRelationType, ErrorResponse, VlmRelationCandidateRequest, VlmRelationCandidateResponse, VlmRelationTypeOption } from "$lib/types/domain";
import type { MessageBundle } from "$lib/i18n/messages";

const defaultModelId = "google/gemma-4-12B-it";
const defaultVlmTimeoutMs = 30_000;
const defaultImageFetchTimeoutMs = 10_000;
const defaultImageMaxBytes = 10 * 1024 * 1024;
const maximumTimeoutMs = 120_000;
const maximumImageMaxBytes = 50 * 1024 * 1024;
const noStoreHeaders = { "cache-control": "no-store" };

export const POST: RequestHandler = async ({ request, locals, params, fetch }) => {
  if (locals.currentUser === null) {
    return errorJson(401, "unauthenticated", locals.messages.signInRequired);
  }
  if (params.taskId === undefined || params.taskPageId === undefined) {
    return errorJson(400, "invalid_route", locals.messages.invalidRoute);
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return errorJson(400, "invalid_payload", locals.messages.invalidPayload);
  }
  const validation = validateCandidatePayload(payload, locals.messages);
  if (validation !== null) return json({ error: validation } satisfies ErrorResponse, { status: 400, headers: noStoreHeaders });
  const candidateRequest = payload as VlmRelationCandidateRequest;

  try {
    const taskPage = retrieveEditableTaskPageForAccess(params.taskId, params.taskPageId, locals.currentUser);

    const normalizedBoxes = normalizeBoxesForSave(candidateRequest.boxes);
    if (!boxesHaveValidCoordinates(normalizedBoxes)) {
      return errorJson(400, "invalid_annotations", locals.messages.invalidAnnotations);
    }
    const sourceBox = normalizedBoxes.find((box: AnnotationBox) => box.boxId === candidateRequest.sourceBoxId);
    const targetBox = normalizedBoxes.find((box: AnnotationBox) => box.boxId === candidateRequest.targetBoxId);
    if (sourceBox === undefined || targetBox === undefined) {
      return errorJson(400, "invalid_annotations", locals.messages.invalidAnnotations);
    }

    const relationTypes = listRelationTypes().filter((type: AnnotationRelationType) => type.isSelectable);
    if (relationTypes.length === 0) {
      return errorJson(400, "relation_type_unavailable", locals.messages.vlmRelationTypeUnavailable);
    }

    const vlmBaseUrl = retrieveSetting("vlm_relation_base_url", "").trim();
    if (vlmBaseUrl === "" || !validateVlmRelationBaseUrl(vlmBaseUrl)) {
      return errorJson(503, "vlm_unavailable", locals.messages.vlmRelationUnavailable);
    }
    const modelId = retrieveSetting("vlm_relation_model", defaultModelId).trim() || defaultModelId;
    const timeoutMs = retrievePositiveIntegerSetting("vlm_relation_timeout_ms", defaultVlmTimeoutMs, maximumTimeoutMs);
    const imageFetchTimeoutMs = retrievePositiveIntegerSetting("vlm_relation_image_fetch_timeout_ms", defaultImageFetchTimeoutMs, maximumTimeoutMs);
    const imageMaxBytes = retrievePositiveIntegerSetting("vlm_relation_image_max_bytes", defaultImageMaxBytes, maximumImageMaxBytes);
    const image = await buildVlmRelationImage({
      imageReference: buildImageUrl(taskPage.documentFolder, taskPage.fileName),
      sourceBox,
      targetBox,
      imageWidth: candidateRequest.imageWidth,
      imageHeight: candidateRequest.imageHeight,
      categories: listCategories(),
      fetch,
      imageFetchTimeoutMs,
      imageMaxBytes,
    });
    if (!image.ok) {
      return errorJson(400, image.code, image.code === "image_too_large" ? locals.messages.imageTooLarge : locals.messages.imageUnavailable);
    }

    const relationTypeOptions = relationTypes.map(toRelationTypeOption);
    const prompt = buildVlmRelationPrompt({
      imagePngBase64: image.imagePngBase64,
      sourceBox: image.sourceBox,
      targetBox: image.targetBox,
      relationTypes: relationTypeOptions,
      language: locals.locale,
    });
    const provider = createOpenAiCompatibleVlmRelationProvider({
      baseUrl: vlmBaseUrl,
      apiKey: process.env.VLM_RELATION_API_KEY ?? null,
      timeoutMs,
      fetch,
    });
    const candidate = await provider.judgeRelation({
      modelId,
      imagePngBase64: image.imagePngBase64,
      sourceBox: image.sourceBox,
      targetBox: image.targetBox,
      relationTypes: relationTypeOptions,
      language: locals.locale,
    });
    return json({ candidate, promptPreview: prompt.promptPreview } satisfies VlmRelationCandidateResponse, { headers: noStoreHeaders });
  } catch (caught) {
    if (isHttpError(caught)) {
      const code = caught.status === 404 ? "not_found" : caught.status === 403 ? "forbidden" : "invalid_payload";
      const reason = caught.status === 403 ? locals.messages.forbidden : caught.status === 404 ? locals.messages.invalidRoute : locals.messages.invalidPayload;
      return errorJson(caught.status, code, reason);
    }
    return errorJson(502, "vlm_invalid_response", locals.messages.vlmInvalidResponse);
  }
};

function validateCandidatePayload(payload: unknown, messages: MessageBundle): { code: string; reason: string } | null {
  if (typeof payload !== "object" || payload === null) return { code: "invalid_payload", reason: messages.invalidPayload };
  const request = payload as Partial<VlmRelationCandidateRequest>;
  if (!Number.isInteger(request.imageWidth) || !Number.isInteger(request.imageHeight)) return { code: "invalid_image_size", reason: messages.invalidImageSize };
  if (!Array.isArray(request.boxes)) return { code: "invalid_annotations", reason: messages.invalidAnnotations };
  if (!request.boxes.every(isValidAnnotationBoxPayload)) return { code: "invalid_annotations", reason: messages.invalidAnnotations };
  if (typeof request.sourceBoxId !== "string" || request.sourceBoxId === "" || typeof request.targetBoxId !== "string" || request.targetBoxId === "" || request.sourceBoxId === request.targetBoxId) return { code: "invalid_annotations", reason: messages.invalidAnnotations };
  return null;
}

function isValidAnnotationBoxPayload(value: unknown): value is AnnotationBox {
  if (typeof value !== "object" || value === null) return false;
  const box = value as Partial<AnnotationBox>;
  return (
    typeof box.boxId === "string" &&
    Array.isArray(box.xyxyNormalized) &&
    box.xyxyNormalized.length === 4 &&
    box.xyxyNormalized.every((coordinate: number): boolean => Number.isFinite(coordinate) && coordinate >= 0 && coordinate <= 1) &&
    Array.isArray(box.categoryIds) &&
    box.categoryIds.every((categoryId: unknown): categoryId is string => typeof categoryId === "string") &&
    typeof box.confidence === "number" &&
    (box.text === null || typeof box.text === "string")
  );
}

function boxesHaveValidCoordinates(boxes: AnnotationBox[]): boolean {
  return boxes.every((box: AnnotationBox): boolean => {
    if (!Array.isArray(box.xyxyNormalized) || box.xyxyNormalized.length !== 4) return false;
    return box.xyxyNormalized.every((value: number): boolean => Number.isFinite(value) && value >= 0 && value <= 1);
  });
}

function retrievePositiveIntegerSetting(key: string, fallback: number, maximum: number): number {
  const value = Number(retrieveSetting(key, String(fallback)));
  if (!Number.isInteger(value) || value <= 0 || value > maximum) return fallback;
  return value;
}

function toRelationTypeOption(relationType: AnnotationRelationType): VlmRelationTypeOption {
  return { id: relationType.id, name: relationType.name, descriptionMarkdown: relationType.descriptionMarkdown };
}

function errorJson(status: number, code: string, reason: string): Response {
  return json({ error: { code, reason } } satisfies ErrorResponse, { status, headers: noStoreHeaders });
}
