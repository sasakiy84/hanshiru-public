// VLM graph type 判定へ渡す prompt と、UI で確認する prompt preview を同じ入力から組み立てる。
import type { LocaleCode, VlmGraphTypeOption, VlmGraphTypePromptPreview, VlmGraphTypePromptTarget } from "$lib/types/domain";

export type VlmGraphTypePromptInput = {
  imagePngBase64: string;
  target: VlmGraphTypePromptTarget;
  typeOptions: VlmGraphTypeOption[];
  language: LocaleCode;
};

export type VlmGraphTypePrompt = {
  systemPrompt: string;
  userPrompt: string;
  promptPreview: VlmGraphTypePromptPreview;
};

export function buildVlmGraphTypePrompt(input: VlmGraphTypePromptInput): VlmGraphTypePrompt {
  const systemPrompt = englishSystemPrompt;
  const targetLabel = input.target.kind === "group"
    ? "group"
    : input.target.kind === "crossPageRelation"
      ? "cross-page relation"
      : "edge";
  const userPrompt = [
    input.language === "en"
      ? `Choose graph types for the existing ${targetLabel} in the image.`
      : `画像内の既存 ${targetLabel} に付ける graph type を選んでください。`,
    "",
    "target:",
    JSON.stringify(input.target),
    "",
    "typeOptions:",
    ...input.typeOptions.map((typeOption: VlmGraphTypeOption): string => `- id: ${typeOption.id}\n  name: ${typeOption.name}\n  description: ${typeOption.descriptionMarkdown.trim() || "(none)"}`),
    "",
    input.language === "en"
      ? "Return JSON only. Choose zero or more IDs from typeOptions. If no type fits, set typeIds to an empty array."
      : "JSON だけを返してください。typeOptions から 0 個以上の ID を選んでください。合う type がない場合は typeIds を空配列にしてください。",
  ].join("\n");
  return {
    systemPrompt,
    userPrompt,
    promptPreview: {
      imageDataUrl: `data:image/png;base64,${input.imagePngBase64}`,
      systemPrompt,
      userPrompt,
      target: input.target,
      typeOptions: input.typeOptions,
    },
  };
}

const englishSystemPrompt = [
  "You are a VLM that assists document image annotation.",
  "The user has already created a graph edge, cross-page relation, or group. Choose zero or more matching type IDs from typeOptions.",
  "Return JSON only: {\"typeIds\": string[], \"typeName\": string | null, \"confidence\": number, \"reason\": string}.",
].join("\n");
