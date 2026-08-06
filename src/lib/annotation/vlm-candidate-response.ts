import type {
  VlmCrossPageGraphTypePromptNode,
  VlmGraphTypeCandidateResponse,
  VlmGraphTypePromptNode,
  VlmGraphTypePromptTarget,
} from "$lib/types/domain";

type UnknownRecord = Record<string, unknown>;

export function parseVlmGraphTypeCandidateResponse(
  value: unknown,
): VlmGraphTypeCandidateResponse | null {
  if (!isRecord(value)) return null;
  const candidate = value.candidate;
  const promptPreview = value.promptPreview;
  if (!isRecord(candidate) || !isRecord(promptPreview)) return null;
  const typeIds = readStringArray(candidate.typeIds);
  const confidence = candidate.confidence;
  if (
    typeIds === null ||
    (candidate.typeName !== null && typeof candidate.typeName !== "string") ||
    typeof confidence !== "number" ||
    !Number.isFinite(confidence) ||
    confidence < 0 ||
    confidence > 1 ||
    typeof candidate.reason !== "string" ||
    typeof candidate.rawText !== "string"
  )
    return null;

  const target = readPromptTarget(promptPreview.target);
  const typeOptions = readTypeOptions(promptPreview.typeOptions);
  if (
    typeof promptPreview.imageDataUrl !== "string" ||
    typeof promptPreview.systemPrompt !== "string" ||
    typeof promptPreview.userPrompt !== "string" ||
    target === null ||
    typeOptions === null
  )
    return null;

  return {
    candidate: {
      typeIds,
      typeName: candidate.typeName,
      confidence,
      reason: candidate.reason,
      rawText: candidate.rawText,
    },
    promptPreview: {
      imageDataUrl: promptPreview.imageDataUrl,
      systemPrompt: promptPreview.systemPrompt,
      userPrompt: promptPreview.userPrompt,
      target,
      typeOptions,
    },
  };
}

export function readErrorReason(value: unknown): string | null {
  if (!isRecord(value) || !isRecord(value.error)) return null;
  return typeof value.error.reason === "string" ? value.error.reason : null;
}

function readPromptTarget(value: unknown): VlmGraphTypePromptTarget | null {
  if (!isRecord(value)) return null;
  if (value.kind === "edge" && typeof value.edgeId === "string") {
    const sourceNode = readPromptNode(value.sourceNode);
    const targetNode = readPromptNode(value.targetNode);
    return sourceNode === null || targetNode === null
      ? null
      : { kind: "edge", edgeId: value.edgeId, sourceNode, targetNode };
  }
  if (
    value.kind === "crossPageRelation" &&
    typeof value.relationId === "string"
  ) {
    const sourceNode = readCrossPagePromptNode(value.sourceNode);
    const targetNode = readCrossPagePromptNode(value.targetNode);
    return sourceNode === null || targetNode === null
      ? null
      : {
          kind: "crossPageRelation",
          relationId: value.relationId,
          sourceNode,
          targetNode,
        };
  }
  if (
    value.kind === "group" &&
    typeof value.groupId === "string" &&
    Array.isArray(value.memberNodes)
  ) {
    const groupNode = readPromptNode(value.groupNode);
    const memberNodes = value.memberNodes.map(readPromptNode);
    return groupNode === null || memberNodes.some((node) => node === null)
      ? null
      : {
          kind: "group",
          groupId: value.groupId,
          groupNode,
          memberNodes: memberNodes as VlmGraphTypePromptNode[],
        };
  }
  return null;
}

function readCrossPagePromptNode(
  value: unknown,
): VlmCrossPageGraphTypePromptNode | null {
  if (
    !isRecord(value) ||
    typeof value.taskPageId !== "string" ||
    typeof value.pageLabel !== "string"
  ) {
    return null;
  }
  const node = readPromptNode(value);
  return node === null
    ? null
    : {
        ...node,
        taskPageId: value.taskPageId,
        pageLabel: value.pageLabel,
      };
}

function readPromptNode(value: unknown): VlmGraphTypePromptNode | null {
  if (!isRecord(value)) return null;
  const xyxyInCrop = readNumberTuple(value.xyxyInCrop);
  if (xyxyInCrop === null || typeof value.label !== "string") return null;
  if (value.nodeType === "box" && typeof value.boxId === "string") {
    const categoryNames = readStringArray(value.categoryNames);
    if (
      categoryNames === null ||
      (value.text !== null && typeof value.text !== "string")
    )
      return null;
    return {
      nodeType: "box",
      boxId: value.boxId,
      label: value.label,
      xyxyInCrop,
      text: value.text,
      categoryNames,
    };
  }
  if (value.nodeType === "group" && typeof value.groupId === "string") {
    const memberBoxIds = readStringArray(value.memberBoxIds);
    return memberBoxIds === null
      ? null
      : {
          nodeType: "group",
          groupId: value.groupId,
          label: value.label,
          xyxyInCrop,
          memberBoxIds,
        };
  }
  return null;
}

function readTypeOptions(
  value: unknown,
): VlmGraphTypeCandidateResponse["promptPreview"]["typeOptions"] | null {
  if (!Array.isArray(value)) return null;
  const options = [];
  for (const option of value) {
    if (
      !isRecord(option) ||
      typeof option.id !== "string" ||
      typeof option.name !== "string" ||
      typeof option.descriptionMarkdown !== "string"
    )
      return null;
    options.push({
      id: option.id,
      name: option.name,
      descriptionMarkdown: option.descriptionMarkdown,
    });
  }
  return options;
}

function readStringArray(value: unknown): string[] | null {
  return Array.isArray(value) && value.every((item) => typeof item === "string")
    ? value
    : null;
}

function readNumberTuple(
  value: unknown,
): [number, number, number, number] | null {
  return Array.isArray(value) &&
    value.length === 4 &&
    value.every((item) => typeof item === "number" && Number.isFinite(item))
    ? [value[0], value[1], value[2], value[3]]
    : null;
}

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
