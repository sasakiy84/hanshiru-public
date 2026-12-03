import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { protectedDocumentImageBaseUrl } from "../../src/lib/server/dataset-files";

export type PrivateDatasetFixture = {
  root: string;
  imagePath: (documentFolder: string, pageFileName: string) => string;
  imageReference: (documentFolder: string, pageFileName: string) => string;
  cleanup: () => void;
};

export function createPrivateDatasetFixture(prefix: string): PrivateDatasetFixture {
  const previousDatasetRoot = process.env.HANSHIRU_IMAGE_ROOT;
  const root = mkdtempSync(join(tmpdir(), prefix));
  process.env.HANSHIRU_IMAGE_ROOT = join(root, "images");
  return {
    root,
    imagePath: (documentFolder: string, pageFileName: string): string => {
      const documentDirectory = join(root, "images", documentFolder);
      mkdirSync(documentDirectory, { recursive: true });
      return join(documentDirectory, pageFileName);
    },
    imageReference: (documentFolder: string, pageFileName: string): string =>
      `${protectedDocumentImageBaseUrl}/${encodeURIComponent(documentFolder)}/${encodeURIComponent(pageFileName)}`,
    cleanup: (): void => {
      if (previousDatasetRoot === undefined) {
        delete process.env.HANSHIRU_IMAGE_ROOT;
      } else {
        process.env.HANSHIRU_IMAGE_ROOT = previousDatasetRoot;
      }
      rmSync(root, { recursive: true, force: true });
    },
  };
}
