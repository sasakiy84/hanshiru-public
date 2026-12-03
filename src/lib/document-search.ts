import type { DocumentRecord } from "./types/domain";

// 全角文字や英字の大小を揃え、文書名・フォルダ名・著者を空白区切りのAND条件で探す。
export function searchDocuments(
  documents: DocumentRecord[],
  query: string,
): DocumentRecord[] {
  const terms = query
    .normalize("NFKC")
    .toLowerCase()
    .split(/\s+/u)
    .filter(Boolean);
  return documents.filter((document) => {
    const text = [document.title, document.folderName, document.creator]
      .join("\n")
      .normalize("NFKC")
      .toLowerCase();
    return terms.every((term) => text.includes(term));
  });
}
