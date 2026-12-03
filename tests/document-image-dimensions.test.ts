import { closeSync, openSync, truncateSync, writeFileSync } from "node:fs";
import { createCanvas } from "canvas";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readDocumentImageDimensions } from "../src/lib/server/document-image-dimensions";
import {
  createPrivateDatasetFixture,
  type PrivateDatasetFixture,
} from "./helpers/private-dataset";

let dataset: PrivateDatasetFixture;
beforeEach(() => {
  dataset = createPrivateDatasetFixture("hanshiru-image-dimensions-");
});
afterEach(() => dataset.cleanup());

describe("document image dimensions", () => {
  it.each(["png", "jpeg"] as const)(
    "reads actual %s dimensions without decoding image pixels",
    async (format) => {
      const bytes =
        format === "png"
          ? createCanvas(320, 240).toBuffer("image/png")
          : createCanvas(320, 240).toBuffer("image/jpeg");
      writeFileSync(dataset.imagePath("book", `1.${format}`), bytes);
      expect(
        await readDocumentImageDimensions({
          imageReference: dataset.imageReference("book", `1.${format}`),
          fetch: globalThis.fetch,
        }),
      ).toEqual({ width: 320, height: 240 });
    },
  );

  it("matches browser dimensions for a JPEG rotated by EXIF orientation", async () => {
    const jpeg = createCanvas(320, 240).toBuffer("image/jpeg");
    // Little-endian TIFF with orientation 6 (90 degrees clockwise).
    const exif = Buffer.from(
      "45786966000049492a0008000000010012010300010000000600000000000000",
      "hex",
    );
    const header = Buffer.from([0xff, 0xe1, 0, exif.length + 2]);
    writeFileSync(
      dataset.imagePath("book", "rotated.jpg"),
      Buffer.concat([jpeg.subarray(0, 2), header, exif, jpeg.subarray(2)]),
    );
    expect(
      await readDocumentImageDimensions({
        imageReference: dataset.imageReference("book", "rotated.jpg"),
        fetch: globalThis.fetch,
      }),
    ).toEqual({ width: 240, height: 320 });
  });

  it("returns an image error for a missing or invalid source", async () => {
    writeFileSync(dataset.imagePath("book", "invalid.jpg"), "not an image");
    for (const file of ["missing.jpg", "invalid.jpg"]) {
      await expect(
        readDocumentImageDimensions({
          imageReference: dataset.imageReference("book", file),
          fetch: globalThis.fetch,
        }),
      ).rejects.toMatchObject({ code: "image_unavailable" });
    }
  });

  it("rejects files over 50 MiB before reading their contents", async () => {
    const path = dataset.imagePath("book", "large.png");
    closeSync(openSync(path, "w"));
    truncateSync(path, 50 * 1024 * 1024 + 1);
    await expect(
      readDocumentImageDimensions({
        imageReference: dataset.imageReference("book", "large.png"),
        fetch: globalThis.fetch,
      }),
    ).rejects.toMatchObject({ code: "image_too_large" });
  });

  it("rejects remote private addresses and non-image paths", async () => {
    for (const imageReference of [
      "http://127.0.0.1/image.jpg",
      "file:///tmp/image.jpg",
      "/media/documents/book/../image.jpg",
    ]) {
      await expect(
        readDocumentImageDimensions({
          imageReference,
          allowedOrigin: "http://127.0.0.1",
          fetch: globalThis.fetch,
        }),
      ).rejects.toMatchObject({ code: "image_unavailable" });
    }
  });
});
