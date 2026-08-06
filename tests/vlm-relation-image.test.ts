import { writeFileSync } from "node:fs";
import { createCanvas } from "canvas";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildVlmRelationImage } from "../src/lib/server/vlm/relation-image";
import type { AnnotationBox } from "../src/lib/types/domain";
import {
  createPrivateDatasetFixture,
  type PrivateDatasetFixture,
} from "./helpers/private-dataset";

let dataset: PrivateDatasetFixture;

beforeEach(() => dataset = createPrivateDatasetFixture("hanshiru-vlm-image-"));
afterEach(() => dataset.cleanup());

describe("VLM relation image crop", () => {
  it("reads protected local image paths without network fetch", async () => {
    const imageReference = writePng("vlm-image-private.png", 120, 80);
    const result = await buildVlmRelationImage({
      imageReference,
      sourceBox: buildBox("source", [0.1, 0.1, 0.3, 0.3]),
      targetBox: buildBox("target", [0.7, 0.5, 0.9, 0.7]),
      imageWidth: 120,
      imageHeight: 80,
      categories: [],
      fetch: async () => {
        throw new Error("private image path must not be fetched");
      },
      imageFetchTimeoutMs: 1000,
      imageMaxBytes: 1024 * 1024,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.imagePngBase64.length).toBeGreaterThan(0);
    expect(result.sourceBox.xyxyInCrop[0]).toBeGreaterThanOrEqual(0);
    expect(result.targetBox.xyxyInCrop[2]).toBeLessThanOrEqual(120);
  });

  it("downscales a large crop to the maximum prompt image dimension", async () => {
    const imageReference = writePng("vlm-image-large.png", 2600, 1400);
    const result = await buildVlmRelationImage({
      imageReference,
      sourceBox: buildBox("source", [0.02, 0.02, 0.08, 0.08]),
      targetBox: buildBox("target", [0.92, 0.86, 0.98, 0.94]),
      imageWidth: 2600,
      imageHeight: 1400,
      categories: [],
      fetch: async () => Response.error(),
      imageFetchTimeoutMs: 1000,
      imageMaxBytes: 10 * 1024 * 1024,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(Math.max(result.targetBox.xyxyInCrop[2], result.targetBox.xyxyInCrop[3])).toBeLessThanOrEqual(2048);
  });
});

function writePng(fileName: string, width: number, height: number): string {
  const pageFileName = `${crypto.randomUUID()}-${fileName}`;
  const filePath = dataset.imagePath("doc", pageFileName);
  const canvas = createCanvas(width, height);
  const context = canvas.getContext("2d");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  writeFileSync(filePath, canvas.toBuffer("image/png"));
  return dataset.imageReference("doc", pageFileName);
}

function buildBox(boxId: string, xyxyNormalized: [number, number, number, number]): AnnotationBox {
  return { boxId, xyxyNormalized, categoryIds: [], confidence: 1, text: null };
}
