import { describe, expect, it } from "vitest";
import { searchDocuments } from "../src/lib/document-search";
import type { DocumentRecord } from "../src/lib/types/domain";

const documents: DocumentRecord[] = [
  {
    id: "a",
    title: "高校 英語 Alpha",
    folderName: "東書_English_I",
    creator: "佐々木",
    repository: "",
    collectionName: "",
    documentType: "",
    thumbnailFileName: "1.png",
    pageCount: 3,
  },
  {
    id: "b",
    title: "高校 英語 Beta",
    folderName: "東書_English_II",
    creator: "田中",
    repository: "",
    collectionName: "",
    documentType: "",
    thumbnailFileName: "1.png",
    pageCount: 2,
  },
  {
    id: "c",
    title: "中学 数学 Alpha",
    folderName: "math",
    creator: "佐々木",
    repository: "",
    collectionName: "",
    documentType: "",
    thumbnailFileName: "1.png",
    pageCount: 1,
  },
];

describe("document suggestions", () => {
  it("requires every search term, regardless of word order", () => {
    expect(
      searchDocuments(documents, "Alpha 高校").map((document) => document.id),
    ).toEqual(["a"]);
    expect(searchDocuments(documents, "高校 数学")).toEqual([]);
  });

  it("matches terms across the title, folder name, and author", () => {
    expect(
      searchDocuments(documents, "東書 高校 佐々木").map(
        (document) => document.id,
      ),
    ).toEqual(["a"]);
  });

  it("normalizes full-width letters and whitespace, letter case, tabs, and repeated spaces", () => {
    expect(
      searchDocuments(documents, "  ａｌｐｈａ　\t高校  ").map(
        (document) => document.id,
      ),
    ).toEqual(["a"]);
  });

  it("keeps the document order for an empty query and handles an empty list", () => {
    expect(searchDocuments(documents, "　 \t")).toEqual(documents);
    expect(searchDocuments([], "英語")).toEqual([]);
  });
});
