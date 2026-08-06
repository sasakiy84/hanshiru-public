import { writeFileSync } from "node:fs";
import { createCanvas, loadImage } from "canvas";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildVlmCrossPageRelationImage } from "../src/lib/server/vlm/cross-page-relation-image";
import type {
  AnnotationBox,
  AnnotationGraphGroup,
  AnnotationNodeRef,
} from "../src/lib/types/domain";
import {
  createPrivateDatasetFixture,
  type PrivateDatasetFixture,
} from "./helpers/private-dataset";

let dataset: PrivateDatasetFixture;

beforeEach(() => dataset = createPrivateDatasetFixture("hanshiru-vlm-cross-page-"));
afterEach(() => dataset.cleanup());

describe("VLM cross-page relation composite image", () => {
  it("combines source and target crops in memory with qualified prompt nodes", async () => {
    const sourceImagePath = writePng("source.png", 240, 160, "#fee2e2");
    const targetImagePath = writePng("target.png", 180, 260, "#dbeafe");
    const sourceBox = buildBox("source-box", [0.1, 0.2, 0.4, 0.6], "Source text");
    const targetBox = buildBox("target-box", [0.45, 0.35, 0.8, 0.75], "Target text");

    const result = await buildVlmCrossPageRelationImage({
      relationId: "cross-relation",
      source: buildEndpoint({
        taskPageId: "source-page",
        pageLabel: "P1 — source.png",
        imageReference: sourceImagePath.imageReference,
        node: { taskPageId: "source-page", nodeType: "box", nodeId: sourceBox.boxId },
        boxes: [sourceBox],
        groups: [],
      }),
      target: buildEndpoint({
        taskPageId: "target-page",
        pageLabel: "P2 — target.png",
        imageReference: targetImagePath.imageReference,
        node: { taskPageId: "target-page", nodeType: "box", nodeId: targetBox.boxId },
        boxes: [targetBox],
        groups: [],
      }),
      categories: [],
      fetch: async () => {
        throw new Error("private image paths must not be fetched");
      },
      imageFetchTimeoutMs: 1_000,
      imageMaxBytes: 1024 * 1024,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const image = await loadImage(Buffer.from(result.imagePngBase64, "base64"));
    expect(image.width).toBeLessThanOrEqual(2048);
    expect(image.height).toBeLessThanOrEqual(2048);
    expect(result.target).toMatchObject({
      kind: "crossPageRelation",
      relationId: "cross-relation",
      sourceNode: {
        taskPageId: "source-page",
        pageLabel: "P1 — source.png",
        boxId: "source-box",
        text: "Source text",
      },
      targetNode: {
        taskPageId: "target-page",
        pageLabel: "P2 — target.png",
        boxId: "target-box",
        text: "Target text",
      },
    });
    expect(result.target.sourceNode.xyxyInCrop[2]).toBeLessThan(
      result.target.targetNode.xyxyInCrop[0],
    );
  });

  it("uses descendant box bounds for a group endpoint", async () => {
    const sourceImagePath = writePng("source-group.png", 200, 200, "#f8fafc");
    const targetImagePath = writePng("target-group.png", 200, 200, "#f8fafc");
    const sourceBox = buildBox("source-box", [0.1, 0.1, 0.3, 0.3], null);
    const childBox = buildBox("child-box", [0.5, 0.45, 0.8, 0.75], null);
    const childGroup: AnnotationGraphGroup = {
      groupId: "child-group",
      groupTypeIds: [],
      members: [
        {
          memberId: "child-member",
          memberType: "box",
          memberBoxId: childBox.boxId,
          memberOrder: 0,
        },
      ],
    };
    const outerGroup: AnnotationGraphGroup = {
      groupId: "outer-group",
      groupTypeIds: [],
      members: [
        {
          memberId: "outer-member",
          memberType: "group",
          memberGroupId: childGroup.groupId,
          memberOrder: 0,
        },
      ],
    };

    const result = await buildVlmCrossPageRelationImage({
      relationId: "cross-group-relation",
      source: buildEndpoint({
        taskPageId: "source-page",
        pageLabel: "P1",
        imageReference: sourceImagePath.imageReference,
        node: { taskPageId: "source-page", nodeType: "box", nodeId: sourceBox.boxId },
        boxes: [sourceBox],
        groups: [],
      }),
      target: buildEndpoint({
        taskPageId: "target-page",
        pageLabel: "P2",
        imageReference: targetImagePath.imageReference,
        node: { taskPageId: "target-page", nodeType: "group", nodeId: outerGroup.groupId },
        boxes: [childBox],
        groups: [outerGroup, childGroup],
      }),
      categories: [],
      fetch: async () => Response.error(),
      imageFetchTimeoutMs: 1_000,
      imageMaxBytes: 1024 * 1024,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.target.targetNode).toMatchObject({
      nodeType: "group",
      groupId: "outer-group",
      memberBoxIds: ["child-box"],
    });
  });

  it("rejects two images whose combined bytes exceed the configured limit", async () => {
    const sourceImagePath = writePng("source-limit.png", 80, 80, "#fef2f2");
    const targetImagePath = writePng("target-limit.png", 80, 80, "#eff6ff");
    const sourceBox = buildBox("source", [0.1, 0.1, 0.5, 0.5], null);
    const targetBox = buildBox("target", [0.1, 0.1, 0.5, 0.5], null);
    const sourceBytes = Bun.file(sourceImagePath.path).size;
    const targetBytes = Bun.file(targetImagePath.path).size;

    const result = await buildVlmCrossPageRelationImage({
      relationId: "too-large",
      source: buildEndpoint({
        taskPageId: "source-page",
        pageLabel: "P1",
        imageReference: sourceImagePath.imageReference,
        node: { taskPageId: "source-page", nodeType: "box", nodeId: sourceBox.boxId },
        boxes: [sourceBox],
        groups: [],
      }),
      target: buildEndpoint({
        taskPageId: "target-page",
        pageLabel: "P2",
        imageReference: targetImagePath.imageReference,
        node: { taskPageId: "target-page", nodeType: "box", nodeId: targetBox.boxId },
        boxes: [targetBox],
        groups: [],
      }),
      categories: [],
      fetch: async () => Response.error(),
      imageFetchTimeoutMs: 1_000,
      imageMaxBytes: Math.max(sourceBytes, targetBytes),
    });

    expect(sourceBytes + targetBytes).toBeGreaterThan(Math.max(sourceBytes, targetBytes));
    expect(result).toEqual({
      ok: false,
      code: "image_too_large",
      reason: "Combined image files are too large.",
    });
  });
});

type EndpointOverrides = {
  taskPageId: string;
  pageLabel: string;
  imageReference: string;
  node: AnnotationNodeRef;
  boxes: AnnotationBox[];
  groups: AnnotationGraphGroup[];
};

function buildEndpoint(overrides: EndpointOverrides): EndpointOverrides {
  return overrides;
}

function writePng(fileName: string, width: number, height: number, color: string): { path: string; imageReference: string } {
  const pageFileName = `${crypto.randomUUID()}-${fileName}`;
  const filePath = dataset.imagePath("doc", pageFileName);
  const canvas = createCanvas(width, height);
  const context = canvas.getContext("2d");
  context.fillStyle = color;
  context.fillRect(0, 0, width, height);
  context.fillStyle = "#0f172a";
  context.fillRect(width * 0.1, height * 0.1, width * 0.25, height * 0.25);
  writeFileSync(filePath, canvas.toBuffer("image/png"));
  return {
    path: filePath,
    imageReference: dataset.imageReference("doc", pageFileName),
  };
}

function buildBox(
  boxId: string,
  xyxyNormalized: [number, number, number, number],
  text: string | null,
): AnnotationBox {
  return { boxId, xyxyNormalized, categoryIds: [], confidence: 1, text };
}
