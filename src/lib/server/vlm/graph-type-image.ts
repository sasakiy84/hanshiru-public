// Graph type 判定用の画像 crop を作り、provider と prompt preview に渡す PNG を生成する。
import { createCanvas, loadImage, type CanvasRenderingContext2D } from "canvas";
import { buildGroupBounds, retrieveGroupMemberBoxIds, type GraphRect } from "$lib/annotation/graph-operations";
import type { FetchLike } from "$lib/server/vlm/graph-type-provider";
import { readImageBytes } from "$lib/server/image-source";
import type { AnnotationBox, AnnotationCategory, AnnotationGraphEdge, AnnotationGraphGroup, AnnotationGraphNode, VlmGraphTypePromptNode, VlmGraphTypePromptTarget } from "$lib/types/domain";

export type VlmGraphTypeImageOptions = {
  imageReference: string;
  imageRootDirectory?: string;
  target: { kind: "edge"; edge: AnnotationGraphEdge } | { kind: "group"; group: AnnotationGraphGroup };
  boxes: AnnotationBox[];
  groups: AnnotationGraphGroup[];
  imageWidth: number;
  imageHeight: number;
  categories: AnnotationCategory[];
  fetch: FetchLike;
  imageFetchTimeoutMs: number;
  imageMaxBytes: number;
};

export type VlmGraphTypeImageResult =
  | {
      ok: true;
      imagePngBase64: string;
      target: VlmGraphTypePromptTarget;
    }
  | { ok: false; code: "image_unavailable" | "image_too_large"; reason: string };

const maximumDecodedPixels = 50_000_000;
const maximumCropDimension = 2048;
const maximumPngBytes = 3 * 1024 * 1024;
const minimumPaddingPx = 32;
const maximumPaddingPx = 240;

export async function buildVlmGraphTypeImage(input: VlmGraphTypeImageOptions): Promise<VlmGraphTypeImageResult> {
  const imageBytes = await readImageBytes(input);
  if (!imageBytes.ok) return imageBytes;
  let image: Awaited<ReturnType<typeof loadImage>>;
  try {
    image = await loadImage(imageBytes.bytes);
  } catch {
    return { ok: false, code: "image_unavailable", reason: "Image could not be decoded." };
  }
  if (image.width * image.height > maximumDecodedPixels) return { ok: false, code: "image_too_large", reason: "Image pixel count is too large." };

  const groupBounds = buildGroupBounds(input.boxes, input.groups, { width: image.width, height: image.height });
  const targetRects = buildTargetRects(input, groupBounds, image.width, image.height);
  if (targetRects === null) return { ok: false, code: "image_unavailable", reason: "Target graph element could not be resolved." };
  const cropRect = buildCropRect(targetRects.map((rect) => rect.rect), image.width, image.height);
  const scale = Math.min(1, maximumCropDimension / Math.max(cropRect.width, cropRect.height));
  const outputWidth = Math.max(1, Math.round(cropRect.width * scale));
  const outputHeight = Math.max(1, Math.round(cropRect.height * scale));
  const canvas = createCanvas(outputWidth, outputHeight);
  const context = canvas.getContext("2d");
  context.drawImage(image, cropRect.x, cropRect.y, cropRect.width, cropRect.height, 0, 0, outputWidth, outputHeight);

  const rectsInCrop = targetRects.map((targetRect) => ({ ...targetRect, xyxyInCrop: scaleRectToCrop(targetRect.rect, cropRect, scale) }));
  for (const targetRect of rectsInCrop) {
    drawLabeledRect(context, targetRect.xyxyInCrop, targetRect.color, targetRect.label);
  }
  const png = canvas.toBuffer("image/png");
  if (png.byteLength > maximumPngBytes) return { ok: false, code: "image_too_large", reason: "Generated crop is too large." };

  const target = buildPromptTarget(input, groupBounds, rectsInCrop);
  if (target === null) return { ok: false, code: "image_unavailable", reason: "Target metadata could not be resolved." };
  return { ok: true, imagePngBase64: png.toString("base64"), target };
}

type TargetRect = {
  key: string;
  rect: GraphRect;
  label: string;
  color: string;
};

type TargetRectInCrop = TargetRect & {
  xyxyInCrop: [number, number, number, number];
};

function buildTargetRects(input: VlmGraphTypeImageOptions, groupBounds: Map<string, GraphRect>, imageWidth: number, imageHeight: number): TargetRect[] | null {
  if (input.target.kind === "edge") {
    const sourceRect = graphNodeRect(input.target.edge.source, input.boxes, groupBounds, imageWidth, imageHeight);
    const targetRect = graphNodeRect(input.target.edge.target, input.boxes, groupBounds, imageWidth, imageHeight);
    if (sourceRect === null || targetRect === null) return null;
    return [
      { key: nodeKey(input.target.edge.source), rect: sourceRect, label: "source", color: "#dc2626" },
      { key: nodeKey(input.target.edge.target), rect: targetRect, label: "target", color: "#2563eb" },
    ];
  }
  const groupRect = groupBounds.get(input.target.group.groupId);
  if (groupRect === undefined) return null;
  const memberRects = input.target.group.members
    .map((member, index): TargetRect | null => {
      const memberNode: AnnotationGraphNode = member.memberType === "box" ? { nodeType: "box", boxId: member.memberBoxId } : { nodeType: "group", groupId: member.memberGroupId };
      const rect = graphNodeRect(memberNode, input.boxes, groupBounds, imageWidth, imageHeight);
      return rect === null ? null : { key: nodeKey(memberNode), rect, label: `member ${index + 1}`, color: "#0f766e" };
    })
    .filter((rect): rect is TargetRect => rect !== null);
  return [{ key: `group:${input.target.group.groupId}`, rect: groupRect, label: "group", color: "#7c3aed" }, ...memberRects];
}

function buildPromptTarget(input: VlmGraphTypeImageOptions, groupBounds: Map<string, GraphRect>, rectsInCrop: TargetRectInCrop[]): VlmGraphTypePromptTarget | null {
  if (input.target.kind === "edge") {
    const sourceNode = promptNodeFromGraphNode(input.target.edge.source, "source", input, groupBounds, rectsInCrop);
    const targetNode = promptNodeFromGraphNode(input.target.edge.target, "target", input, groupBounds, rectsInCrop);
    if (sourceNode === null || targetNode === null) return null;
    return { kind: "edge", edgeId: input.target.edge.edgeId, sourceNode, targetNode };
  }
  const groupNode = promptNodeFromGraphNode({ nodeType: "group", groupId: input.target.group.groupId }, "group", input, groupBounds, rectsInCrop);
  if (groupNode === null) return null;
  const memberNodes = input.target.group.members
    .map((member, index): VlmGraphTypePromptNode | null => {
      const memberNode: AnnotationGraphNode = member.memberType === "box" ? { nodeType: "box", boxId: member.memberBoxId } : { nodeType: "group", groupId: member.memberGroupId };
      return promptNodeFromGraphNode(memberNode, `member ${index + 1}`, input, groupBounds, rectsInCrop);
    })
    .filter((node): node is VlmGraphTypePromptNode => node !== null);
  return { kind: "group", groupId: input.target.group.groupId, groupNode, memberNodes };
}

function promptNodeFromGraphNode(node: AnnotationGraphNode, label: string, input: VlmGraphTypeImageOptions, groupBounds: Map<string, GraphRect>, rectsInCrop: TargetRectInCrop[]): VlmGraphTypePromptNode | null {
  const rect = rectsInCrop.find((item) => item.key === nodeKey(node));
  if (rect === undefined) return null;
  if (node.nodeType === "box") {
    const box = input.boxes.find((item: AnnotationBox) => item.boxId === node.boxId);
    if (box === undefined) return null;
    return {
      nodeType: "box",
      boxId: box.boxId,
      label,
      xyxyInCrop: rect.xyxyInCrop,
      text: truncateText(box.text),
      categoryNames: box.categoryIds.map((categoryId: string): string | null => input.categories.find((category: AnnotationCategory) => category.id === categoryId)?.name ?? null).filter((name): name is string => name !== null),
    };
  }
  const group = input.groups.find((item: AnnotationGraphGroup) => item.groupId === node.groupId);
  if (group === undefined || !groupBounds.has(group.groupId)) return null;
  return {
    nodeType: "group",
    groupId: group.groupId,
    label,
    xyxyInCrop: rect.xyxyInCrop,
    memberBoxIds: retrieveGroupMemberBoxIds(input.groups, group),
  };
}

function graphNodeRect(node: AnnotationGraphNode, boxes: AnnotationBox[], groupBounds: Map<string, GraphRect>, imageWidth: number, imageHeight: number): GraphRect | null {
  if (node.nodeType === "group") return groupBounds.get(node.groupId) ?? null;
  const box = boxes.find((item: AnnotationBox) => item.boxId === node.boxId);
  if (box === undefined) return null;
  const [x1, y1, x2, y2] = box.xyxyNormalized;
  const left = Math.min(x1, x2) * imageWidth;
  const top = Math.min(y1, y2) * imageHeight;
  const right = Math.max(x1, x2) * imageWidth;
  const bottom = Math.max(y1, y2) * imageHeight;
  return { x: left, y: top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) };
}

function buildCropRect(rects: GraphRect[], imageWidth: number, imageHeight: number): GraphRect {
  const left = Math.min(...rects.map((rect: GraphRect) => rect.x));
  const top = Math.min(...rects.map((rect: GraphRect) => rect.y));
  const right = Math.max(...rects.map((rect: GraphRect) => rect.x + rect.width));
  const bottom = Math.max(...rects.map((rect: GraphRect) => rect.y + rect.height));
  const padding = Math.min(maximumPaddingPx, Math.max(minimumPaddingPx, Math.max(right - left, bottom - top) * 0.2));
  const x = Math.max(0, left - padding);
  const y = Math.max(0, top - padding);
  const cropRight = Math.min(imageWidth, right + padding);
  const cropBottom = Math.min(imageHeight, bottom + padding);
  return { x, y, width: Math.max(1, cropRight - x), height: Math.max(1, cropBottom - y) };
}

function scaleRectToCrop(rect: GraphRect, crop: GraphRect, scale: number): [number, number, number, number] {
  return [
    Math.round((rect.x - crop.x) * scale),
    Math.round((rect.y - crop.y) * scale),
    Math.round((rect.x + rect.width - crop.x) * scale),
    Math.round((rect.y + rect.height - crop.y) * scale),
  ];
}

function drawLabeledRect(context: CanvasRenderingContext2D, rect: [number, number, number, number], color: string, label: string): void {
  const [x1, y1, x2, y2] = rect;
  context.save();
  context.strokeStyle = color;
  context.lineWidth = 4;
  context.strokeRect(x1, y1, Math.max(1, x2 - x1), Math.max(1, y2 - y1));
  context.fillStyle = color;
  context.fillRect(x1, Math.max(0, y1 - 24), Math.max(68, label.length * 10), 24);
  context.fillStyle = "#ffffff";
  context.font = "16px sans-serif";
  context.fillText(label, x1 + 6, Math.max(16, y1 - 7));
  context.restore();
}

function nodeKey(node: AnnotationGraphNode): string {
  return node.nodeType === "box" ? `box:${node.boxId}` : `group:${node.groupId}`;
}

function truncateText(text: string | null): string | null {
  if (text === null) return null;
  return text.length <= 500 ? text : text.slice(0, 500);
}
