export const recentDocumentsStorageKey = "hanshiru.recentDocuments";
export const maxRecentDocuments = 8;

export function parseRecentDocumentFolders(value: unknown): string[] {
  const folders: string[] = [];
  if (!Array.isArray(value)) return folders;
  for (const folder of value) {
    if (
      typeof folder !== "string" ||
      folder.trim() === "" ||
      folders.includes(folder)
    )
      continue;
    folders.push(folder);
    if (folders.length === maxRecentDocuments) break;
  }
  return folders;
}

export function readRecentDocumentFolders(): string[] {
  try {
    const stored = window.localStorage.getItem(recentDocumentsStorageKey);
    return stored === null
      ? []
      : parseRecentDocumentFolders(JSON.parse(stored));
  } catch {
    return [];
  }
}

export function rememberRecentDocument(folder: string): void {
  try {
    const folders = parseRecentDocumentFolders([
      folder,
      ...readRecentDocumentFolders(),
    ]);
    window.localStorage.setItem(
      recentDocumentsStorageKey,
      JSON.stringify(folders),
    );
  } catch {
    // 履歴を保存できないブラウザでも文書を閲覧できるようにする。
  }
}
