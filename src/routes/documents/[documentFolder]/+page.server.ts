import { error } from "@sveltejs/kit";
import { buildImageUrl, listDocumentPages, retrieveDocumentByFolder } from "$lib/server/repositories";
import type { PageServerLoad } from "./$types";
import type { DocumentPageRecord } from "$lib/types/domain";

type DocumentPagePreview = DocumentPageRecord & {
  imageUrl: string;
};

export const load: PageServerLoad = async ({ params }) => {
  const document = retrieveDocumentByFolder(params.documentFolder);
  if (document === null) {
    throw error(404, { message: "Document was not found." });
  }
  const pages: DocumentPagePreview[] = listDocumentPages(document.id).map((page: DocumentPageRecord) => ({
    ...page,
    imageUrl: buildImageUrl(document.folderName, page.fileName)
  }));
  return {
    document,
    pages
  };
};
