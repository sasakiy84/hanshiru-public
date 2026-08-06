import { describe, expect, it } from "vitest";
import { buildCropPreviewLayout } from "../src/lib/annotation/crop-preview";

describe("crop preview layout", () => {
  it("fits the selected region within the preview and offsets the source image", () => {
    expect(buildCropPreviewLayout({
      imageWidth: 100,
      imageHeight: 200,
      xyxyNormalized: [0.25, 0.25, 0.75, 0.75],
      previewWidth: 100,
      previewHeight: 50,
    })).toEqual({
      cropWidth: 25,
      cropHeight: 50,
      imageWidth: 50,
      imageHeight: 100,
      offsetX: -12.5,
      offsetY: -25,
    });
  });

  it("sorts and clamps normalized coordinates to the image", () => {
    expect(buildCropPreviewLayout({
      imageWidth: 100,
      imageHeight: 100,
      xyxyNormalized: [1.2, 0.8, -0.2, 0.2],
      previewWidth: 100,
      previewHeight: 100,
    })).toEqual({
      cropWidth: 100,
      cropHeight: 60.00000000000001,
      imageWidth: 100,
      imageHeight: 100,
      offsetX: -0,
      offsetY: -20,
    });
  });

  it("rejects zero-area regions and invalid dimensions", () => {
    expect(buildCropPreviewLayout({
      imageWidth: 100,
      imageHeight: 100,
      xyxyNormalized: [0.5, 0.2, 0.5, 0.8],
      previewWidth: 76,
      previewHeight: 57,
    })).toBeNull();
    expect(buildCropPreviewLayout({
      imageWidth: Number.NaN,
      imageHeight: 100,
      xyxyNormalized: [0.1, 0.1, 0.2, 0.2],
      previewWidth: 76,
      previewHeight: 57,
    })).toBeNull();
  });
});
