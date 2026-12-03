import { describe, expect, it } from "vitest";
import { parseDocumentListPayload, parseMetadataDocumentFromPayload } from "../src/lib/server/metadata-import";

describe("canonical metadata JSON", () => {
  it("reads the document and page keys used by the documented format", () => {
    const [document] = parseDocumentListPayload({ documents: [{ folderName: "book", title: "Science", collectionName: "Collection", documentType: "textbook", thumbnailFileName: "001.jpg" }] });
    expect(parseMetadataDocumentFromPayload(document.folderName, document, { folderName: "book", pages: [{ fileName: "001.jpg", width: 100, height: 200 }] })).toMatchObject({ folderName: "book", title: "Science", collectionName: "Collection", documentType: "textbook", thumbnailFileName: "001.jpg", pages: [{ fileName: "001.jpg", pageOrder: 1, width: 100, height: 200 }] });
  });

  it.each([
    [{ folderName: "book" }],
    { documents: [{ folder_name: "book" }] },
    { documents: [{ folderName: "book", collection_name: "Collection" }] },
    { documents: [null] },
    { documents: [{ folderName: "book", title: 7 }] },
  ])("rejects an unsupported document list %#", (payload) => {
    expect(() => parseDocumentListPayload(payload)).toThrow();
  });

  it.each([
    { files: [{ fileName: "001.jpg" }] },
    { pages: [{ file_name: "001.jpg" }] },
    { pages: [{ name: "001.jpg" }] },
    { pages: [{}] },
    { pages: [{ fileName: "001.jpg", width: -1 }] },
    { folderName: "another-book", pages: [] },
  ])("rejects an unsupported page payload %#", (payload) => {
    expect(() => parseMetadataDocumentFromPayload("book", {}, payload)).toThrow();
  });
});
