import { describe, expect, it } from "vitest";
import { parseBoxJsonDocument } from "../src/lib/server/box-json";

function parse(payload: unknown) {
  return parseBoxJsonDocument({
    documentFolder: "book",
    pageFileName: "001.jpeg",
    imageUrl: "/image",
    payload,
  });
}
const box = { xyxyNormalized: [0.1, 0.2, 0.5, 0.6], categoryIds: ["見出し"] };

describe("box_json rectangle candidates", () => {
  it("reads labels and generates stable IDs without image metadata", () => {
    const result = parse({ boxes: [box] });
    expect(result).toEqual({
      documentFolder: "book",
      pageFileName: "001.jpeg",
      imageUrl: "/image",
      imageWidth: null,
      imageHeight: null,
      boxes: [{ ...box, boxId: "candidate-box-1", confidence: 1, text: null }],
      groups: [],
      edges: [],
    });
    expect(parse({ boxes: [box] })).toEqual(result);
  });

  it("preserves explicit IDs, text, confidence, and optional dimensions", () => {
    const result = parse({
      imageWidth: 100,
      imageHeight: 200,
      boxes: [{ ...box, boxId: "box-1", confidence: 0.8, text: "本文" }],
    });
    expect(result).toMatchObject({
      imageWidth: 100,
      imageHeight: 200,
      boxes: [{ ...box, boxId: "box-1", confidence: 0.8, text: "本文" }],
    });
  });

  it("accepts a processed page with no rectangles", () => {
    expect(parse({ boxes: [] }).boxes).toEqual([]);
  });

  it.each([
    { annotations: { boxes: [box] } },
    { paragraphs: [] },
    {
      boxes: [{ xyxy_normalized: box.xyxyNormalized, category_ids: ["title"] }],
    },
    { boxes: [{ ...box, class: "title" }] },
    { boxes: [box], groups: [] },
    { boxes: [{ ...box, xyxyNormalized: [0.5, 0.2, 0.1, 0.6] }] },
    { boxes: [{ ...box, confidence: null }] },
    {
      boxes: [
        { ...box, boxId: "same" },
        { ...box, boxId: "same" },
      ],
    },
  ])("rejects unsupported or invalid input %#", (payload) => {
    expect(() => parse(payload)).toThrow();
  });
});
