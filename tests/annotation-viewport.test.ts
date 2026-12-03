import { describe, expect, it } from "vitest";
import { imageScaleToFit } from "../src/lib/annotation/viewport";

describe("画像全体を表示領域へ収める倍率", () => {
  it.each([
    {
      image: { width: 4000, height: 6000 },
      viewport: { width: 1000, height: 780 },
      expected: 764 / 6000,
    },
    {
      image: { width: 6000, height: 4000 },
      viewport: { width: 780, height: 1000 },
      expected: 764 / 6000,
    },
    {
      image: { width: 1200, height: 1600 },
      viewport: { width: 390, height: 208 },
      expected: 0.12,
    },
  ])(
    "各辺8pxの余白を残し、縦横の制限に合わせて最大表示する: $image",
    ({ image, viewport, expected }) => {
      expect(imageScaleToFit(image, viewport, 8)).toBeCloseTo(expected);
    },
  );

  it("小さな画像を原寸より拡大しない", () => {
    expect(
      imageScaleToFit(
        { width: 100, height: 100 },
        { width: 1000, height: 800 },
        8,
      ),
    ).toBe(1);
  });

  it("表示領域が確定するまで倍率を返さない", () => {
    expect(
      imageScaleToFit(
        { width: 1200, height: 1600 },
        { width: 1000, height: 0 },
        8,
      ),
    ).toBeNull();
  });
});
