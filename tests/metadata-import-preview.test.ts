import { describe, expect, it } from "vitest";
import {
  buildMetadataImportChanges,
  hasMetadataImportChanges,
  parseMetadataImportPreview,
} from "../src/lib/metadata-import-preview";
import type {
  DocumentRecord,
  DocumentPageRecord,
  MetadataDocumentInput,
  MetadataImportPreview,
} from "../src/lib/types/domain";

const existing: DocumentRecord = {
  id: "doc",
  folderName: "book",
  title: "Book",
  creator: "Author",
  repository: "",
  collectionName: "",
  documentType: "",
  thumbnailFileName: "1.jpeg",
  pageCount: 2,
};
const input: MetadataDocumentInput = {
  folderName: "book",
  title: "Book",
  creator: "Author",
  repository: "",
  collectionName: "",
  documentType: "",
  thumbnailFileName: "1.jpeg",
  pages: [
    { fileName: "1.jpeg", pageOrder: 1, width: null, height: null },
    { fileName: "2.jpeg", pageOrder: 2, width: null, height: null },
  ],
};
function page(
  fileName: string,
  pageOrder: number,
  documentId = "doc",
): DocumentPageRecord {
  return {
    id: `${documentId}-${fileName}`,
    documentId,
    fileName,
    pageOrder,
    width: 100,
    height: 200,
  };
}
function preview(): MetadataImportPreview {
  return {
    ...buildMetadataImportChanges([input], [], []),
    fingerprint: "a".repeat(64),
  };
}

describe("metadata import changes", () => {
  it("lists the initial document fields and every added page", () => {
    const result = preview();
    expect(result.counts).toEqual({
      documents: { added: 1, updated: 0, unchanged: 0, retained: 0 },
      pages: { added: 2, updated: 0, unchanged: 0, retained: 0 },
    });
    expect(result.documents[0].fields).toContainEqual({
      field: "title",
      before: null,
      after: "Book",
    });
    expect(result.documents[0].pages).toEqual([
      { fileName: "1.jpeg", status: "added", beforeOrder: null, afterOrder: 1 },
      { fileName: "2.jpeg", status: "added", beforeOrder: null, afterOrder: 2 },
    ]);
    expect(hasMetadataImportChanges(result)).toBe(true);
    expect(parseMetadataImportPreview(result)).toEqual(result);
  });

  it("shows before/after values, page order changes, and omitted pages and documents", () => {
    const changed = structuredClone(input);
    changed.title = "New title";
    changed.creator = "";
    changed.pages[0].pageOrder = 3;
    changed.pages.push({
      fileName: "3.jpeg",
      pageOrder: 4,
      width: null,
      height: null,
    });
    const result = buildMetadataImportChanges(
      [changed],
      [
        { ...existing, pageCount: 3 },
        { ...existing, id: "retained", folderName: "other", pageCount: 1 },
      ],
      [
        page("1.jpeg", 1),
        page("2.jpeg", 2),
        page("4.jpeg", 5),
        page("other.jpeg", 1, "retained"),
      ],
    );
    expect(result.counts).toEqual({
      documents: { added: 0, updated: 1, unchanged: 0, retained: 1 },
      pages: { added: 1, updated: 1, unchanged: 1, retained: 2 },
    });
    expect(result.documents[0].fields).toEqual([
      { field: "title", before: "Book", after: "New title" },
      { field: "creator", before: "Author", after: "" },
      { field: "pageCount", before: 3, after: 4 },
    ]);
    expect(result.documents[0].pages).toContainEqual({
      fileName: "1.jpeg",
      status: "updated",
      beforeOrder: 1,
      afterOrder: 3,
    });
    expect(result.documents[0].pages).toContainEqual({
      fileName: "4.jpeg",
      status: "retained",
      beforeOrder: 5,
      afterOrder: 5,
    });
    expect(result.documents[1]).toMatchObject({
      folderName: "other",
      status: "retained",
    });
  });

  it("reports no updates for identical metadata and ignores supplied dimensions", () => {
    const same = structuredClone(input);
    same.pages[0].width = 999;
    const result = {
      ...buildMetadataImportChanges(
        [same],
        [existing],
        [page("1.jpeg", 1), page("2.jpeg", 2)],
      ),
      fingerprint: "b".repeat(64),
    };
    expect(result.counts.documents.unchanged).toBe(1);
    expect(result.counts.pages.unchanged).toBe(2);
    expect(result.documents[0].fields).toEqual([]);
    expect(result.documents[0].pages).toEqual([]);
    expect(hasMetadataImportChanges(result)).toBe(false);
  });

  it("rejects malformed previews and totals that do not match their detail rows", () => {
    const valid = preview();
    expect(
      parseMetadataImportPreview({ ...valid, fingerprint: "invalid" }),
    ).toBeNull();
    expect(
      parseMetadataImportPreview({
        ...valid,
        counts: {
          ...valid.counts,
          pages: { ...valid.counts.pages, added: 42 },
        },
      }),
    ).toBeNull();
    expect(
      parseMetadataImportPreview({
        ...valid,
        documents: [
          {
            ...valid.documents[0],
            fields: [{ field: "pageCount", before: null, after: "2" }],
          },
        ],
      }),
    ).toBeNull();
    expect(
      parseMetadataImportPreview({
        ...valid,
        documents: [
          {
            ...valid.documents[0],
            pages: [
              {
                fileName: "1.jpeg",
                status: "updated",
                beforeOrder: null,
                afterOrder: 1,
              },
            ],
          },
        ],
      }),
    ).toBeNull();
    expect(
      parseMetadataImportPreview({
        ...valid,
        documents: [{ ...valid.documents[0], unexpected: true }],
      }),
    ).toBeNull();
  });
});
