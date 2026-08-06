import type { AnnotationBox } from "$lib/types/domain";

export type CropPreviewLayout = {
  cropWidth: number;
  cropHeight: number;
  imageWidth: number;
  imageHeight: number;
  offsetX: number;
  offsetY: number;
};

type CropPreviewInput = {
  imageWidth: number;
  imageHeight: number;
  xyxyNormalized: AnnotationBox["xyxyNormalized"];
  previewWidth: number;
  previewHeight: number;
};

export function buildCropPreviewLayout({
  imageWidth,
  imageHeight,
  xyxyNormalized,
  previewWidth,
  previewHeight,
}: CropPreviewInput): CropPreviewLayout | null {
  if (
    !isPositiveFinite(imageWidth) ||
    !isPositiveFinite(imageHeight) ||
    !isPositiveFinite(previewWidth) ||
    !isPositiveFinite(previewHeight) ||
    !xyxyNormalized.every(Number.isFinite)
  ) {
    return null;
  }

  const [rawX1, rawY1, rawX2, rawY2] = xyxyNormalized;
  const x1 = clamp(Math.min(rawX1, rawX2));
  const y1 = clamp(Math.min(rawY1, rawY2));
  const x2 = clamp(Math.max(rawX1, rawX2));
  const y2 = clamp(Math.max(rawY1, rawY2));
  const regionWidth = (x2 - x1) * imageWidth;
  const regionHeight = (y2 - y1) * imageHeight;
  if (regionWidth <= 0 || regionHeight <= 0) return null;

  const scale = Math.min(
    previewWidth / regionWidth,
    previewHeight / regionHeight,
  );
  return {
    cropWidth: regionWidth * scale,
    cropHeight: regionHeight * scale,
    imageWidth: imageWidth * scale,
    imageHeight: imageHeight * scale,
    offsetX: -x1 * imageWidth * scale,
    offsetY: -y1 * imageHeight * scale,
  };
}

function clamp(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function isPositiveFinite(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}
