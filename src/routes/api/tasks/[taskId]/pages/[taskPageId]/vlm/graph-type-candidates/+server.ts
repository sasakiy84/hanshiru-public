import { isHttpError, json, type RequestHandler } from "@sveltejs/kit";
import { normalizeBoxesForSave } from "$lib/annotation/geometry";
import { normalizeGraphForSave } from "$lib/annotation/graph";
import { buildVlmCrossPageRelationImage } from "$lib/server/vlm/cross-page-relation-image";
import { buildVlmGraphTypeImage } from "$lib/server/vlm/graph-type-image";
import { buildVlmGraphTypePrompt } from "$lib/server/vlm/graph-type-prompt";
import type { FetchLike } from "$lib/server/vlm/graph-type-provider";
import { createOpenAiCompatibleVlmGraphTypeProvider, validateVlmRelationBaseUrl } from "$lib/server/vlm/openai-compatible";
import { AnnotationStateConflictError, buildImageUrl, listCategories, listGroupTypes, listRelationTypes, retrieveCrossPageRelationVlmTarget, retrieveEditableTaskPageForAccess, retrieveSetting } from "$lib/server/repositories";
import type { AnnotationBox, AnnotationGraphEdge, AnnotationGraphGroup, AnnotationGroupType, AnnotationRelationType, CurrentUser, ErrorResponse, VlmGraphTypeCandidateRequest, VlmGraphTypeCandidateResponse, VlmGraphTypeOption } from "$lib/types/domain";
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
  const candidateRequest = payload as VlmGraphTypeCandidateRequest;

  try {
    const typeOptions = retrieveTypeOptions(candidateRequest.target.kind);
    if (typeOptions.length === 0) {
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
    const categories = listCategories();
    const image = isCrossPageCandidateRequest(candidateRequest)
      ? await buildCrossPageCandidateImage({
          taskId: params.taskId,
          taskPageId: params.taskPageId,
          request: candidateRequest,
          user: locals.currentUser,
          categories,
          fetch,
          imageFetchTimeoutMs,
          imageMaxBytes,
        })
      : await buildLocalCandidateImage({
          taskId: params.taskId,
          taskPageId: params.taskPageId,
          request: candidateRequest,
          user: locals.currentUser,
          categories,
          fetch,
          imageFetchTimeoutMs,
          imageMaxBytes,
        });
    if (!image.ok) {
      if (image.code === "invalid_annotations") {
        return errorJson(400, "invalid_annotations", locals.messages.invalidAnnotations);
      }
      return errorJson(400, image.code, image.code === "image_too_large" ? locals.messages.imageTooLarge : locals.messages.imageUnavailable);
    }

    const prompt = buildVlmGraphTypePrompt({
      imagePngBase64: image.imagePngBase64,
      target: image.target,
      typeOptions,
      language: locals.locale,
    });
    const provider = createOpenAiCompatibleVlmGraphTypeProvider({
      baseUrl: vlmBaseUrl,
      apiKey: process.env.VLM_RELATION_API_KEY ?? null,
      timeoutMs,
      fetch,
    });
    const candidate = await provider.judgeGraphType({
      modelId,
      imagePngBase64: image.imagePngBase64,
      target: image.target,
      typeOptions,
      language: locals.locale,
    });
    return json({ candidate, promptPreview: prompt.promptPreview } satisfies VlmGraphTypeCandidateResponse, { headers: noStoreHeaders });
  } catch (caught) {
    if (caught instanceof AnnotationStateConflictError) {
      return errorJson(409, "state_version_conflict", locals.messages.taskStateChanged);
    }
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
  const request = payload as {
    target?: unknown;
    stateVersion?: unknown;
    imageWidth?: unknown;
    imageHeight?: unknown;
    boxes?: unknown;
    groups?: unknown;
    edges?: unknown;
  };
  if (!isValidTargetPayload(request.target)) return { code: "invalid_annotations", reason: messages.invalidAnnotations };
  if (request.target.kind === "crossPageRelation") {
    return Number.isInteger(request.stateVersion)
      ? null
      : { code: "invalid_annotations", reason: messages.invalidAnnotations };
  }
  if (!Number.isInteger(request.imageWidth) || !Number.isInteger(request.imageHeight)) return { code: "invalid_image_size", reason: messages.invalidImageSize };
  if (!Array.isArray(request.boxes) || !request.boxes.every(isValidAnnotationBoxPayload)) return { code: "invalid_annotations", reason: messages.invalidAnnotations };
  if (!Array.isArray(request.groups) || !Array.isArray(request.edges)) return { code: "invalid_annotations", reason: messages.invalidAnnotations };
  return null;
}

function isValidTargetPayload(value: unknown): value is VlmGraphTypeCandidateRequest["target"] {
  if (typeof value !== "object" || value === null) return false;
  const target = value as Partial<VlmGraphTypeCandidateRequest["target"]>;
  return (target.kind === "edge" && typeof target.edgeId === "string" && target.edgeId !== "")
    || (target.kind === "group" && typeof target.groupId === "string" && target.groupId !== "")
    || (target.kind === "crossPageRelation" && typeof target.relationId === "string" && target.relationId !== "");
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

type LocalVlmGraphTypeCandidateRequest = Extract<VlmGraphTypeCandidateRequest, { target: { kind: "edge" | "group" } }>;
type CrossPageVlmGraphTypeCandidateRequest = Extract<VlmGraphTypeCandidateRequest, { target: { kind: "crossPageRelation" } }>;

function isCrossPageCandidateRequest(
  request: VlmGraphTypeCandidateRequest,
): request is CrossPageVlmGraphTypeCandidateRequest {
  return request.target.kind === "crossPageRelation";
}

function retrieveTarget(request: LocalVlmGraphTypeCandidateRequest, groups: AnnotationGraphGroup[], edges: AnnotationGraphEdge[]): { kind: "edge"; edge: AnnotationGraphEdge } | { kind: "group"; group: AnnotationGraphGroup } | null {
  const target = request.target;
  if (target.kind === "edge") {
    const edge = edges.find((item: AnnotationGraphEdge) => item.edgeId === target.edgeId);
    return edge === undefined ? null : { kind: "edge", edge };
  }
  const group = groups.find((item: AnnotationGraphGroup) => item.groupId === target.groupId);
  return group === undefined ? null : { kind: "group", group };
}

function retrieveTypeOptions(kind: VlmGraphTypeCandidateRequest["target"]["kind"]): VlmGraphTypeOption[] {
  if (kind === "edge" || kind === "crossPageRelation") return listRelationTypes().filter((type: AnnotationRelationType) => type.isSelectable).map(toTypeOption);
  return listGroupTypes().filter((type: AnnotationGroupType) => type.isSelectable).map(toTypeOption);
}

async function buildLocalCandidateImage(input: {
  taskId: string;
  taskPageId: string;
  request: LocalVlmGraphTypeCandidateRequest;
  user: CurrentUser;
  categories: ReturnType<typeof listCategories>;
  fetch: FetchLike;
  imageFetchTimeoutMs: number;
  imageMaxBytes: number;
}) {
  const taskPage = retrieveEditableTaskPageForAccess(input.taskId, input.taskPageId, input.user);
  const normalizedBoxes = normalizeBoxesForSave(input.request.boxes);
  if (!boxesHaveValidCoordinates(normalizedBoxes)) {
    return { ok: false as const, code: "invalid_annotations" as const, reason: "Invalid box coordinates." };
  }
  const graph = normalizeGraphForSave({
    boxes: normalizedBoxes,
    groups: input.request.groups,
    edges: input.request.edges,
    relationTypeIds: listRelationTypes().map((type: AnnotationRelationType) => type.id),
    groupTypeIds: listGroupTypes().map((type: AnnotationGroupType) => type.id),
  });
  const target = retrieveTarget(input.request, graph.groups, graph.edges);
  if (target === null) {
    return { ok: false as const, code: "invalid_annotations" as const, reason: "Target graph element was not found." };
  }
  return await buildVlmGraphTypeImage({
    imageReference: buildImageUrl(taskPage.documentFolder, taskPage.fileName),
    target,
    boxes: normalizedBoxes,
    groups: graph.groups,
    imageWidth: input.request.imageWidth,
    imageHeight: input.request.imageHeight,
    categories: input.categories,
    fetch: input.fetch,
    imageFetchTimeoutMs: input.imageFetchTimeoutMs,
    imageMaxBytes: input.imageMaxBytes,
  });
}

async function buildCrossPageCandidateImage(input: {
  taskId: string;
  taskPageId: string;
  request: CrossPageVlmGraphTypeCandidateRequest;
  user: CurrentUser;
  categories: ReturnType<typeof listCategories>;
  fetch: FetchLike;
  imageFetchTimeoutMs: number;
  imageMaxBytes: number;
}) {
  const snapshot = retrieveCrossPageRelationVlmTarget(
    input.taskId,
    input.taskPageId,
    input.request.target.relationId,
    input.request.stateVersion,
    input.user,
  );
  return await buildVlmCrossPageRelationImage({
    relationId: snapshot.relation.relationId,
    source: {
      taskPageId: snapshot.relation.source.taskPageId,
      pageLabel: `P${snapshot.source.taskPage.taskPageOrder} — ${snapshot.source.taskPage.fileName}`,
      imageReference: buildImageUrl(snapshot.source.taskPage.documentFolder, snapshot.source.taskPage.fileName),
      node: snapshot.relation.source,
      boxes: snapshot.source.page.boxes,
      groups: snapshot.source.page.groups,
    },
    target: {
      taskPageId: snapshot.relation.target.taskPageId,
      pageLabel: `P${snapshot.target.taskPage.taskPageOrder} — ${snapshot.target.taskPage.fileName}`,
      imageReference: buildImageUrl(snapshot.target.taskPage.documentFolder, snapshot.target.taskPage.fileName),
      node: snapshot.relation.target,
      boxes: snapshot.target.page.boxes,
      groups: snapshot.target.page.groups,
    },
    categories: input.categories,
    fetch: input.fetch,
    imageFetchTimeoutMs: input.imageFetchTimeoutMs,
    imageMaxBytes: input.imageMaxBytes,
  });
}

function retrievePositiveIntegerSetting(key: string, fallback: number, maximum: number): number {
  const value = Number(retrieveSetting(key, String(fallback)));
  if (!Number.isInteger(value) || value <= 0 || value > maximum) return fallback;
  return value;
}

function toTypeOption(type: AnnotationRelationType | AnnotationGroupType): VlmGraphTypeOption {
  return { id: type.id, name: type.name, descriptionMarkdown: type.descriptionMarkdown };
}

function errorJson(status: number, code: string, reason: string): Response {
  return json({ error: { code, reason } } satisfies ErrorResponse, { status, headers: noStoreHeaders });
}
