import { buildImageUrl, listDocumentPages, listDocuments } from "$lib/server/repositories";
import type { PageServerLoad } from "./$types";
import type { DocumentRecord } from "$lib/types/domain";

type DocumentListItem = DocumentRecord & {
  firstPageImageUrl: string | null;
  firstPageFileName: string | null;
};

export const load: PageServerLoad = async () => {
  const documents: DocumentListItem[] = listDocuments().map((document: DocumentRecord) => {
    const firstPage = listDocumentPages(document.id)[0] ?? null;
    return {
      ...document,
      firstPageImageUrl: firstPage === null ? null : buildImageUrl(document.folderName, firstPage.fileName),
      firstPageFileName: firstPage?.fileName ?? null
    };
  });
  return { documents };
};
