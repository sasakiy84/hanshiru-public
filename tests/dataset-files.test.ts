import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  parseProtectedDocumentImageReference,
  resolveDatasetImageFile,
} from "../src/lib/server/dataset-files";
import {
  createPrivateDatasetFixture,
  type PrivateDatasetFixture,
} from "./helpers/private-dataset";

let dataset: PrivateDatasetFixture;

beforeEach(() => {
  dataset = createPrivateDatasetFixture("hanshiru-dataset-files-");
});

afterEach(() => dataset.cleanup());

describe("private dataset image resolution", () => {
  it("resolves an allowed image inside the configured dataset root", () => {
    const imagePath = dataset.imagePath("doc", "001.png");
    writeFileSync(imagePath, new Uint8Array([1, 2, 3]));

    expect(resolveDatasetImageFile("doc", "001.png")).toMatchObject({
      path: imagePath,
      contentType: "image/png",
      size: 3,
    });
  });

  it("rejects traversal segments and encoded separators", () => {
    expect(resolveDatasetImageFile("..", "outside.jpg")).toBeNull();
    expect(
      parseProtectedDocumentImageReference(
        "/media/documents/doc%2Foutside/001.jpg",
      ),
    ).toBeNull();
  });

  it("rejects a symlink that resolves outside the private image root", () => {
    const outsideFile = join(dataset.root, "outside.jpg");
    writeFileSync(outsideFile, new Uint8Array([1, 2, 3]));
    const documentDirectory = join(dataset.root, "images", "doc");
    mkdirSync(documentDirectory, { recursive: true });
    symlinkSync(outsideFile, join(documentDirectory, "linked.jpg"));

    expect(resolveDatasetImageFile("doc", "linked.jpg")).toBeNull();
  });
});
