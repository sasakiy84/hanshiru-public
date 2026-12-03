import {
  resolveDatasetImageFile,
  type DatasetImageFile,
} from "$lib/server/dataset-files";
import {
  retrieveImageRootDirectory,
  retrieveDocumentByFolder,
  retrieveDocumentPageByFolderAndFile,
} from "$lib/server/repositories";
import type { RequestHandler } from "./$types";

const privateImageHeaders = {
  "cache-control": "private, no-cache",
  "cross-origin-resource-policy": "same-origin",
  "x-content-type-options": "nosniff",
};

export const GET: RequestHandler = async ({ request, locals, params }) => {
  if (locals.currentUser === null) return emptyErrorResponse(401);

  const document = retrieveDocumentByFolder(params.documentFolder);
  const page = retrieveDocumentPageByFolderAndFile(
    params.documentFolder,
    params.pageFileName,
  );
  if (document === null || page === null || page.documentId !== document.id) {
    return emptyErrorResponse(404);
  }
  const image = resolveDatasetImageFile(
    params.documentFolder,
    params.pageFileName,
    retrieveImageRootDirectory(),
  );
  if (image === null) return emptyErrorResponse(404);

  const etag = buildImageEtag(image);
  const headers = new Headers(privateImageHeaders);
  headers.set("content-type", image.contentType);
  headers.set("content-length", String(image.size));
  headers.set("etag", etag);
  if (request.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(Bun.file(image.path), { headers });
};

function emptyErrorResponse(status: 401 | 404): Response {
  return new Response(null, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function buildImageEtag(image: DatasetImageFile): string {
  return `W/"${image.size.toString(16)}-${Math.trunc(image.modifiedAtMs).toString(16)}"`;
}
