import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadMetadataDocuments } from "../src/lib/server/metadata-import";

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("local metadata import", () => {
  it("loads the three-page public demo metadata", async () => {
    await expect(loadMetadataDocuments(join(process.cwd(), "demo-data", "dataset"))).resolves.toEqual([
      {
        folderName: "文書1",
        title: "文書1",
        creator: "",
        repository: "hanshiru-public-demo",
        collectionName: "Hanshiru demo",
        documentType: "demo",
        thumbnailFileName: "001-002.jpeg",
        pages: [
          {
            fileName: "001-002.jpeg",
            pageOrder: 1,
            width: 2480,
            height: 1754,
          },
          {
            fileName: "003-004.jpeg",
            pageOrder: 2,
            width: 2480,
            height: 1754,
          },
          {
            fileName: "005-006.jpeg",
            pageOrder: 3,
            width: 2480,
            height: 1754,
          },
        ],
      },
    ]);
  });

  it("loads a document list and per-document metadata outside the static directory", async () => {
    const datasetRoot = mkdtempSync(join(tmpdir(), "hanshiru-metadata-"));
    directories.push(datasetRoot);
    const documentFolder = "science-book";
    mkdirSync(join(datasetRoot, "metadata", documentFolder), {
      recursive: true,
    });
    writeFileSync(
      join(datasetRoot, "metadata", "all-documents.json"),
      JSON.stringify({
        documents: [{ folderName: documentFolder, title: "Science" }],
      }),
    );
    writeFileSync(
      join(datasetRoot, "metadata", documentFolder, "metadata.json"),
      JSON.stringify({ pages: [{ fileName: "001.jpg", width: 100, height: 200 }] }),
    );

    await expect(loadMetadataDocuments(datasetRoot)).resolves.toEqual([
      expect.objectContaining({
        folderName: documentFolder,
        title: "Science",
        pages: [
          {
            fileName: "001.jpg",
            pageOrder: 1,
            width: 100,
            height: 200,
          },
        ],
      }),
    ]);
  });

  it("rejects a document folder that escapes the metadata root", async () => {
    const datasetRoot = mkdtempSync(join(tmpdir(), "hanshiru-metadata-"));
    directories.push(datasetRoot);
    mkdirSync(join(datasetRoot, "metadata"), { recursive: true });
    writeFileSync(
      join(datasetRoot, "metadata", "all-documents.json"),
      JSON.stringify({ documents: [{ folderName: "..", title: "Outside" }] }),
    );

    await expect(loadMetadataDocuments(datasetRoot)).rejects.toThrow(
      "metadata document folder is invalid",
    );
  });
});
