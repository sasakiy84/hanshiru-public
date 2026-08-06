import { describe, expect, it } from "vitest";
import { buildVlmGraphTypePrompt } from "../src/lib/server/vlm/graph-type-prompt";
import { parseVlmGraphTypeResponse } from "../src/lib/server/vlm/graph-type-response";
import { createOpenAiCompatibleVlmGraphTypeProvider } from "../src/lib/server/vlm/openai-compatible";
import type { VlmGraphTypeJudgeInput, VlmGraphTypeOption } from "../src/lib/types/domain";

const typeOptions: VlmGraphTypeOption[] = [
  { id: "rel-caption", name: "caption_of", descriptionMarkdown: "caption" },
  { id: "rel-points", name: "points_to", descriptionMarkdown: "" },
];

describe("VLM graph type response parser", () => {
  it("parses typeIds and keeps repository type order", () => {
    const parsed = parseVlmGraphTypeResponse(
      '{"typeIds":["rel-points","rel-caption"],"confidence":0.8,"reason":"both"}',
      typeOptions,
    );

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.result).toMatchObject({
      typeIds: ["rel-caption", "rel-points"],
      typeName: "caption_of + points_to",
      confidence: 0.8,
      reason: "both",
    });
  });

  it("accepts legacy relation type fields for model output drift", () => {
    const parsed = parseVlmGraphTypeResponse(
      '```json\n{"relationTypeName":"POINTS_TO","confidence":1.2,"reason":"arrow"}\n```',
      typeOptions,
    );

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.result.typeIds).toEqual(["rel-points"]);
    expect(parsed.result.confidence).toBe(1);
  });

  it("rejects a response without a type field", () => {
    const parsed = parseVlmGraphTypeResponse('{"confidence":0.4,"reason":"none"}', typeOptions);

    expect(parsed).toEqual({
      ok: false,
      code: "vlm_invalid_response",
      reason: "VLM response is missing typeIds.",
    });
  });
});

describe("OpenAI-compatible VLM graph type provider", () => {
  it("sends the same prompt and image that prompt preview builds", async () => {
    const input = buildJudgeInput();
    const prompt = buildVlmGraphTypePrompt(input);
    let submittedBody: unknown = null;
    const provider = createOpenAiCompatibleVlmGraphTypeProvider({
      baseUrl: "http://vlm.test/v1",
      apiKey: "secret-key",
      timeoutMs: 1000,
      fetch: async (_url, init) => {
        submittedBody = JSON.parse(String(init?.body));
        return Response.json({
          choices: [
            {
              message: {
                content: '{"typeIds":["rel-caption"],"confidence":0.8,"reason":"caption"}',
              },
            },
          ],
        });
      },
    });

    const result = await provider.judgeGraphType(input);

    const body = submittedBody as {
      temperature: number;
      max_tokens: number;
      response_format: { type: string };
      messages: Array<{ role: string; content: string | Array<{ type: string; text?: string; image_url?: { url: string } }> }>;
    };
    expect(result.typeIds).toEqual(["rel-caption"]);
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

function buildJudgeInput(): VlmGraphTypeJudgeInput {
  return {
    modelId: "google/gemma-4-12B-it",
    imagePngBase64: "ZmFrZQ==",
    target: {
      kind: "edge",
      edgeId: "edge-1",
      sourceNode: { nodeType: "box", boxId: "b1", label: "source", xyxyInCrop: [1, 2, 3, 4], text: "source", categoryNames: ["figure"] },
      targetNode: { nodeType: "box", boxId: "b2", label: "target", xyxyInCrop: [5, 6, 7, 8], text: "target", categoryNames: ["caption"] },
    },
    typeOptions,
    language: "ja",
  };
}
