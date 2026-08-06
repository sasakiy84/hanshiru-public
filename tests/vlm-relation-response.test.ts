import { describe, expect, it } from "vitest";
import { parseVlmRelationResponse } from "../src/lib/server/vlm/relation-response";
import { buildVlmRelationPrompt } from "../src/lib/server/vlm/relation-prompt";
import { createOpenAiCompatibleVlmRelationProvider } from "../src/lib/server/vlm/openai-compatible";
import type { VlmRelationJudgeInput, VlmRelationTypeOption } from "../src/lib/types/domain";

const relationTypes: VlmRelationTypeOption[] = [
  { id: "rel-caption", name: "caption_of", descriptionMarkdown: "caption" },
  { id: "rel-points", name: "points_to", descriptionMarkdown: "" },
];

describe("VLM relation response parser", () => {
  it("parses fenced JSON and matches a relation type by case-insensitive name", () => {
    const parsed = parseVlmRelationResponse(
      '```json\n{"hasRelation":true,"relationTypeName":"CAPTION_OF","confidence":1.5,"reason":"ok"}\n```',
      relationTypes,
    );

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.result).toMatchObject({
      hasRelation: true,
      relationTypeIds: ["rel-caption"],
      relationTypeName: "caption_of",
      confidence: 1,
      reason: "ok",
    });
  });

  it("normalizes an unknown relation type to null without fuzzy matching", () => {
    const parsed = parseVlmRelationResponse(
      '{"hasRelation":true,"relationTypeId":"rel-unknown","relationTypeName":"caption","confidence":0.4,"reason":"near"}',
      relationTypes,
    );

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.result.relationTypeIds).toEqual([]);
    expect(parsed.result.relationTypeName).toBe("caption");
  });

  it("rejects a response that does not contain JSON", () => {
    const parsed = parseVlmRelationResponse("no relation", relationTypes);

    expect(parsed).toEqual({
      ok: false,
      code: "vlm_invalid_response",
      reason: "VLM response did not include a JSON object.",
    });
  });

  it("parses the first candidate object when the model repeats another JSON object before the answer", () => {
    const parsed = parseVlmRelationResponse(
      'Use {"hasRelation":"boolean"} as the schema. Answer: {"has_relation":true,"relation_type_name":"points_to","confidence":0.7,"reason":"arrow points"}',
      relationTypes,
    );

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.result).toMatchObject({
      hasRelation: true,
      relationTypeIds: ["rel-points"],
      relationTypeName: "points_to",
      confidence: 0.7,
      reason: "arrow points",
    });
  });
});

describe("OpenAI-compatible VLM relation provider", () => {
  it("uses an English system prompt even when the user prompt language is Japanese", () => {
    const prompt = buildVlmRelationPrompt(buildJudgeInput());

    expect(prompt.systemPrompt).toContain("You are a VLM that assists document image annotation.");
    expect(prompt.systemPrompt).not.toContain("あなたは");
    expect(prompt.userPrompt).toContain("画像内の source box と target box");
  });

  it("sends the same prompt and image that prompt preview builds", async () => {
    const input = buildJudgeInput();
    const prompt = buildVlmRelationPrompt(input);
    let submittedBody: unknown = null;
    const provider = createOpenAiCompatibleVlmRelationProvider({
      baseUrl: "http://vlm.test/v1",
      apiKey: "secret-key",
      timeoutMs: 1000,
      fetch: async (_url, init) => {
        submittedBody = JSON.parse(String(init?.body));
        return Response.json({
          choices: [
            {
              message: {
                content: '{"hasRelation":true,"relationTypeId":"rel-caption","confidence":0.8,"reason":"caption"}',
              },
            },
          ],
        });
      },
    });

    const result = await provider.judgeRelation(input);

    const body = submittedBody as {
      temperature: number;
      max_tokens: number;
      response_format: { type: string };
      messages: Array<{ role: string; content: string | Array<{ type: string; text?: string; image_url?: { url: string } }> }>;
    };
    expect(result.relationTypeIds).toEqual(["rel-caption"]);
    expect(body.temperature).toBe(0);
    expect(body.max_tokens).toBe(512);
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.messages[0]).toEqual({ role: "system", content: prompt.systemPrompt });
    expect(body.messages[1].content).toEqual([
      { type: "text", text: prompt.userPrompt },
      { type: "image_url", image_url: { url: prompt.promptPreview.imageDataUrl } },
    ]);
  });
});

function buildJudgeInput(): VlmRelationJudgeInput {
  return {
    modelId: "google/gemma-4-12B-it",
    imagePngBase64: "ZmFrZQ==",
    sourceBox: { boxId: "b1", label: "source", xyxyInCrop: [1, 2, 3, 4], text: "source", categoryNames: ["figure"] },
    targetBox: { boxId: "b2", label: "target", xyxyInCrop: [5, 6, 7, 8], text: "target", categoryNames: ["caption"] },
    relationTypes,
    language: "ja",
  };
}
