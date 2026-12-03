import { describe, expect, it } from "vitest";
import { parseRecentDocumentFolders } from "../src/lib/recent-documents";

describe("最近見た文書の履歴", () => {
  it("新しい順序を保ち、再訪した文書の重複を取り除く", () => {
    expect(
      parseRecentDocumentFolders(["文書B", "文書A", "文書B", "文書C"]),
    ).toEqual(["文書B", "文書A", "文書C"]);
  });

  it("有効な文書を最大8件まで保持する", () => {
    expect(
      parseRecentDocumentFolders(
        Array.from({ length: 10 }, (_, index) => `文書${index}`),
      ),
    ).toEqual(Array.from({ length: 8 }, (_, index) => `文書${index}`));
  });

  it("フォルダ名の空白を変えずに、不正な項目と空の名前を除く", () => {
    expect(
      parseRecentDocumentFolders([
        null,
        1,
        false,
        {},
        "",
        "  ",
        "文書 1 ",
        "文書2",
      ]),
    ).toEqual(["文書 1 ", "文書2"]);
  });

  it.each([null, undefined, {}, "invalid"])(
    "配列以外は空の履歴として扱う: %j",
    (value) => {
      expect(parseRecentDocumentFolders(value)).toEqual([]);
    },
  );
});
