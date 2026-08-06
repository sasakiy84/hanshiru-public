// OpenAI-compatible chat completions endpoint へ画像付き relation 判定 request を送る。
import { buildVlmGraphTypePrompt } from "$lib/server/vlm/graph-type-prompt";
import { parseVlmGraphTypeResponse } from "$lib/server/vlm/graph-type-response";
import type { VlmGraphTypeProvider } from "$lib/server/vlm/graph-type-provider";
import { buildVlmRelationPrompt } from "$lib/server/vlm/relation-prompt";
import { parseVlmRelationResponse } from "$lib/server/vlm/relation-response";
import type { FetchLike, VlmRelationProvider } from "$lib/server/vlm/relation-provider";
import type { VlmGraphTypeJudgeInput, VlmGraphTypeJudgeResult, VlmRelationJudgeInput, VlmRelationJudgeResult } from "$lib/types/domain";

export type OpenAiCompatibleVlmProviderOptions = {
  baseUrl: string;
  apiKey: string | null;
  timeoutMs: number;
  fetch: FetchLike;
};

type ChatCompletionResponse = {
  choices?: Array<{
    message?: {
      content?: string | Array<{ type?: string; text?: string }>;
    };
  }>;
};

export function createOpenAiCompatibleVlmRelationProvider(options: OpenAiCompatibleVlmProviderOptions): VlmRelationProvider {
  return {
    async judgeRelation(input: VlmRelationJudgeInput): Promise<VlmRelationJudgeResult> {
      const prompt = buildVlmRelationPrompt({
        imagePngBase64: input.imagePngBase64,
        sourceBox: input.sourceBox,
        targetBox: input.targetBox,
        relationTypes: input.relationTypes,
        language: input.language,
      });
      const controller = new AbortController();
      const timeout = setTimeout((): void => controller.abort(), options.timeoutMs);
      try {
        const response = await options.fetch(new URL("chat/completions", ensureTrailingSlash(options.baseUrl)), {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(options.apiKey === null ? {} : { authorization: `Bearer ${options.apiKey}` }),
          },
          body: JSON.stringify({
            model: input.modelId,
            temperature: 0,
            max_tokens: 512,
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: prompt.systemPrompt },
              {
                role: "user",
                content: [
                  { type: "text", text: prompt.userPrompt },
                  { type: "image_url", image_url: { url: `data:image/png;base64,${input.imagePngBase64}` } },
                ],
              },
            ],
          }),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("VLM endpoint returned an error.");
        const body = (await response.json()) as ChatCompletionResponse;
        const rawText = extractContentText(body);
        if (rawText === null) throw new Error("VLM endpoint returned an invalid response.");
        const parsed = parseVlmRelationResponse(rawText, input.relationTypes);
        if (!parsed.ok) throw new Error(parsed.reason);
        return parsed.result;
      } finally {
        clearTimeout(timeout);
      }
    },
  };
}

export function createOpenAiCompatibleVlmGraphTypeProvider(options: OpenAiCompatibleVlmProviderOptions): VlmGraphTypeProvider {
  return {
    async judgeGraphType(input: VlmGraphTypeJudgeInput): Promise<VlmGraphTypeJudgeResult> {
      const prompt = buildVlmGraphTypePrompt({
        imagePngBase64: input.imagePngBase64,
        target: input.target,
        typeOptions: input.typeOptions,
        language: input.language,
      });
      const controller = new AbortController();
      const timeout = setTimeout((): void => controller.abort(), options.timeoutMs);
      try {
        const response = await options.fetch(new URL("chat/completions", ensureTrailingSlash(options.baseUrl)), {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(options.apiKey === null ? {} : { authorization: `Bearer ${options.apiKey}` }),
          },
          body: JSON.stringify({
            model: input.modelId,
            temperature: 0,
            max_tokens: 512,
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: prompt.systemPrompt },
              {
                role: "user",
                content: [
                  { type: "text", text: prompt.userPrompt },
                  { type: "image_url", image_url: { url: `data:image/png;base64,${input.imagePngBase64}` } },
                ],
              },
            ],
          }),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("VLM endpoint returned an error.");
        const body = (await response.json()) as ChatCompletionResponse;
        const rawText = extractContentText(body);
        if (rawText === null) throw new Error("VLM endpoint returned an invalid response.");
        const parsed = parseVlmGraphTypeResponse(rawText, input.typeOptions);
        if (!parsed.ok) throw new Error(parsed.reason);
        return parsed.result;
      } finally {
        clearTimeout(timeout);
      }
    },
  };
}

export function validateVlmRelationBaseUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && url.username === "" && url.password === "" && url.search === "" && url.hash === "";
  } catch {
    return false;
  }
}

function ensureTrailingSlash(value: string): string {
  return value.endsWith("/") ? value : `${value}/`;
}

function extractContentText(body: ChatCompletionResponse): string | null {
  const content = body.choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const texts = content.map((part: { type?: string; text?: string }): string => part.text ?? "").filter((text: string): boolean => text !== "");
    return texts.length === 0 ? null : texts.join("\n");
  }
  return null;
}
