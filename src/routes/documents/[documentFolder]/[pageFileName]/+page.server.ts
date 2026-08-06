import { error } from "@sveltejs/kit";
import { buildImageUrl, listAdminPreviewOptions, listCategories, listDocumentPages, listGroupTypeCompositeColors, listGroupTypes, listRelationTypeCompositeColors, listRelationTypes, retrieveDocumentByFolder, retrieveDocumentPageByFolderAndFile, retrieveGroupTypeColorDefaults, retrieveRelationTypeColorDefaults } from "$lib/server/repositories";
import type { PageServerLoad } from "./$types";
import type { AnnotationDocument, DocumentPageRecord } from "$lib/types/domain";

type PageNavigationItem = {
  fileName: string;
  pageOrder: number;
};

export const load: PageServerLoad = async ({ params, locals }) => {
  const document = retrieveDocumentByFolder(params.documentFolder);
  if (document === null) {
    throw error(404, { message: "Document was not found." });
  }

  const page = retrieveDocumentPageByFolderAndFile(params.documentFolder, params.pageFileName);
  if (page === null || page.documentId !== document.id) {
    throw error(404, { message: "Document page was not found." });
  }

  const pages = listDocumentPages(document.id);
  const pageIndex = pages.findIndex((candidate: DocumentPageRecord) => candidate.id === page.id);
  const previousPage = toNavigationItem(pageIndex > 0 ? pages[pageIndex - 1] : null);
  const nextPage = toNavigationItem(pageIndex >= 0 && pageIndex < pages.length - 1 ? pages[pageIndex + 1] : null);
  const options = listAdminPreviewOptions(page.id, locals.currentUser);
  const documentState: AnnotationDocument = {
    documentFolder: document.folderName,
    pageFileName: page.fileName,
    imageUrl: buildImageUrl(document.folderName, page.fileName),
    imageWidth: page.width,
    imageHeight: page.height,
    boxes: [],
    groups: [],
    edges: []
  };

  return {
    document,
    page,
    previousPage,
    nextPage,
    documentState,
    categories: listCategories(),
    relationTypes: listRelationTypes(),
    groupTypes: listGroupTypes(),
    relationTypeCompositeColors: listRelationTypeCompositeColors(),
    groupTypeCompositeColors: listGroupTypeCompositeColors(),
    relationTypeColorDefaults: retrieveRelationTypeColorDefaults(),
    groupTypeColorDefaults: retrieveGroupTypeColorDefaults(),
    options,
    selectedTarget: ""
  };
};

function toNavigationItem(page: DocumentPageRecord | null): PageNavigationItem | null {
  return page === null ? null : { fileName: page.fileName, pageOrder: page.pageOrder };
}
