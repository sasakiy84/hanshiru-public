// VLM relation 判定へ渡す prompt と、UI で確認する prompt preview を同じ入力から組み立てる。
import type { LocaleCode, VlmRelationBox, VlmRelationPromptPreview, VlmRelationTypeOption } from "$lib/types/domain";

export type VlmRelationPromptInput = {
  imagePngBase64: string;
  sourceBox: VlmRelationBox;
  targetBox: VlmRelationBox;
  relationTypes: VlmRelationTypeOption[];
  language: LocaleCode;
};

export type VlmRelationPrompt = {
  systemPrompt: string;
  userPrompt: string;
  promptPreview: VlmRelationPromptPreview;
};

export function buildVlmRelationPrompt(input: VlmRelationPromptInput): VlmRelationPrompt {
  const systemPrompt = englishSystemPrompt;
  const userPrompt = [
    input.language === "en"
      ? "Judge whether the source box and target box in the image have a semantic relation."
      : "画像内の source box と target box に意味的な関係があるかを判定してください。",
    "",
    "source:",
    formatBox(input.sourceBox),
    "",
    "target:",
    formatBox(input.targetBox),
    "",
    "relationTypes:",
    ...input.relationTypes.map((relationType: VlmRelationTypeOption): string => `- id: ${relationType.id}\n  name: ${relationType.name}\n  description: ${relationType.descriptionMarkdown.trim() || "(none)"}`),
    "",
    input.language === "en"
      ? "Return JSON only. If there is no relation, set hasRelation to false and relationTypeIds to an empty array."
      : "JSON だけを返してください。関係がない場合は hasRelation を false、relationTypeIds を空配列にしてください。",
  ].join("\n");
  return {
    systemPrompt,
    userPrompt,
    promptPreview: {
      imageDataUrl: `data:image/png;base64,${input.imagePngBase64}`,
      systemPrompt,
      userPrompt,
      sourceBox: input.sourceBox,
      targetBox: input.targetBox,
      relationTypes: input.relationTypes,
    },
  };
}

const englishSystemPrompt = [
  "You are a VLM that assists document image annotation.",
  "Judge whether the source box and target box have a relation, and choose zero or more relation types from relationTypes.",
  "Return JSON only: {\"hasRelation\": boolean, \"relationTypeIds\": string[], \"relationTypeName\": string | null, \"confidence\": number, \"reason\": string}.",
].join("\n");

function formatBox(box: VlmRelationBox): string {
  return JSON.stringify({
    boxId: box.boxId,
    label: box.label,
    xyxyInCrop: box.xyxyInCrop,
    text: box.text,
    categoryNames: box.categoryNames,
  });
}
