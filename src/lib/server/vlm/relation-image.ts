// Relation 判定用の画像 crop を作り、provider と prompt preview に渡す PNG を生成する。
import { createCanvas, loadImage, type CanvasRenderingContext2D } from "canvas";
import { readVlmImageBytes } from "$lib/server/vlm/image-source";
import type { FetchLike } from "$lib/server/vlm/relation-provider";
import type { AnnotationBox, AnnotationCategory, VlmRelationBox } from "$lib/types/domain";

export type VlmRelationImageOptions = {
  imageReference: string;
  sourceBox: AnnotationBox;
  targetBox: AnnotationBox;
  imageWidth: number;
  imageHeight: number;
  categories: AnnotationCategory[];
  fetch: FetchLike;
  imageFetchTimeoutMs: number;
  imageMaxBytes: number;
};

export type VlmRelationImageResult =
  | {
      ok: true;
      imagePngBase64: string;
      sourceBox: VlmRelationBox;
      targetBox: VlmRelationBox;
    }
  | { ok: false; code: "image_unavailable" | "image_too_large"; reason: string };

const maximumDecodedPixels = 50_000_000;
const maximumCropDimension = 2048;
const maximumPngBytes = 3 * 1024 * 1024;
const minimumPaddingPx = 32;
const maximumPaddingPx = 240;

export async function buildVlmRelationImage(input: VlmRelationImageOptions): Promise<VlmRelationImageResult> {
  const imageBytes = await readVlmImageBytes(input);
  if (!imageBytes.ok) return imageBytes;
  let image: Awaited<ReturnType<typeof loadImage>>;
  try {
    image = await loadImage(imageBytes.bytes);
  } catch {
    return { ok: false, code: "image_unavailable", reason: "Image could not be decoded." };
  }
  if (image.width * image.height > maximumDecodedPixels) return { ok: false, code: "image_too_large", reason: "Image pixel count is too large." };

  const sourceRect = normalizedBoxToPixelRect(input.sourceBox, image.width, image.height);
  const targetRect = normalizedBoxToPixelRect(input.targetBox, image.width, image.height);
  const cropRect = buildCropRect(sourceRect, targetRect, image.width, image.height);
  const scale = Math.min(1, maximumCropDimension / Math.max(cropRect.width, cropRect.height));
  const outputWidth = Math.max(1, Math.round(cropRect.width * scale));
  const outputHeight = Math.max(1, Math.round(cropRect.height * scale));
  const canvas = createCanvas(outputWidth, outputHeight);
  const context = canvas.getContext("2d");
  context.drawImage(image, cropRect.x, cropRect.y, cropRect.width, cropRect.height, 0, 0, outputWidth, outputHeight);
  const sourceInCrop = scaleRectToCrop(sourceRect, cropRect, scale);
  const targetInCrop = scaleRectToCrop(targetRect, cropRect, scale);
  drawLabeledRect(context, sourceInCrop, "#dc2626", "source");
  drawLabeledRect(context, targetInCrop, "#2563eb", "target");
  const png = canvas.toBuffer("image/png");
  if (png.byteLength > maximumPngBytes) return { ok: false, code: "image_too_large", reason: "Generated crop is too large." };
  return {
    ok: true,
    imagePngBase64: png.toString("base64"),
    sourceBox: toVlmRelationBox(input.sourceBox, "source", sourceInCrop, input.categories),
    targetBox: toVlmRelationBox(input.targetBox, "target", targetInCrop, input.categories),
  };
}

type PixelRect = { x: number; y: number; width: number; height: number };

function normalizedBoxToPixelRect(box: AnnotationBox, imageWidth: number, imageHeight: number): PixelRect {
  const [x1, y1, x2, y2] = box.xyxyNormalized;
  const left = Math.min(x1, x2) * imageWidth;
  const top = Math.min(y1, y2) * imageHeight;
  const right = Math.max(x1, x2) * imageWidth;
  const bottom = Math.max(y1, y2) * imageHeight;
  return { x: left, y: top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) };
}

function buildCropRect(source: PixelRect, target: PixelRect, imageWidth: number, imageHeight: number): PixelRect {
  const left = Math.min(source.x, target.x);
  const top = Math.min(source.y, target.y);
  const right = Math.max(source.x + source.width, target.x + target.width);
  const bottom = Math.max(source.y + source.height, target.y + target.height);
  const padding = Math.min(maximumPaddingPx, Math.max(minimumPaddingPx, Math.max(right - left, bottom - top) * 0.2));
  const x = Math.max(0, left - padding);
  const y = Math.max(0, top - padding);
  const cropRight = Math.min(imageWidth, right + padding);
  const cropBottom = Math.min(imageHeight, bottom + padding);
  return { x, y, width: Math.max(1, cropRight - x), height: Math.max(1, cropBottom - y) };
}

function scaleRectToCrop(rect: PixelRect, crop: PixelRect, scale: number): [number, number, number, number] {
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

function toVlmRelationBox(box: AnnotationBox, label: "source" | "target", rect: [number, number, number, number], categories: AnnotationCategory[]): VlmRelationBox {
  const categoryNames = box.categoryIds.map((categoryId: string): string | null => categories.find((category: AnnotationCategory) => category.id === categoryId)?.name ?? null).filter((name): name is string => name !== null);
  return { boxId: box.boxId, label, xyxyInCrop: rect, text: truncateText(box.text), categoryNames };
}

function truncateText(text: string | null): string | null {
  if (text === null) return null;
  return text.length <= 500 ? text : text.slice(0, 500);
}
