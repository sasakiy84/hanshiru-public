import { realpathSync, statSync } from "node:fs";
import { extname, isAbsolute, relative, resolve } from "node:path";

export const defaultDatasetRoot = "data/datasets";
export const protectedDocumentImageBaseUrl = "/media/documents";

export type DatasetImageFile = {
  path: string;
  contentType: "image/jpeg" | "image/png" | "image/webp";
  size: number;
  modifiedAtMs: number;
};

const imageContentTypes = new Map<string, DatasetImageFile["contentType"]>([
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".png", "image/png"],
  [".webp", "image/webp"],
]);

export function configuredDatasetRoot(): string {
  return process.env.HANSHIRU_DATASET_ROOT?.trim() || defaultDatasetRoot;
}

export function resolveDatasetRoot(): string {
  return resolve(configuredDatasetRoot());
}

export function resolveDatasetImageFile(
  documentFolder: string,
  pageFileName: string,
  datasetRoot: string = resolveDatasetRoot(),
): DatasetImageFile | null {
  if (
    !isSafeDatasetPathSegment(documentFolder) ||
    !isSafeDatasetPathSegment(pageFileName)
  ) {
    return null;
  }
  const contentType = imageContentTypes.get(extname(pageFileName).toLowerCase());
  if (contentType === undefined) return null;

  try {
    const imageRoot = realpathSync(resolve(datasetRoot, "images"));
    const filePath = realpathSync(
      resolve(imageRoot, documentFolder, pageFileName),
    );
    const relativePath = relative(imageRoot, filePath);
    if (
      relativePath === "" ||
      relativePath.startsWith("..") ||
      isAbsolute(relativePath)
    ) {
      return null;
    }
    const fileStat = statSync(filePath);
    if (!fileStat.isFile()) return null;
    return {
      path: filePath,
      contentType,
      size: fileStat.size,
      modifiedAtMs: fileStat.mtimeMs,
    };
  } catch {
    return null;
  }
}

export function parseProtectedDocumentImageReference(
  imageReference: string,
): { documentFolder: string; pageFileName: string } | null {
  const prefix = `${protectedDocumentImageBaseUrl}/`;
  if (!imageReference.startsWith(prefix)) return null;
  const encodedSegments = imageReference.slice(prefix.length).split("/");
  if (encodedSegments.length !== 2) return null;
  try {
    const documentFolder = decodeURIComponent(encodedSegments[0]);
    const pageFileName = decodeURIComponent(encodedSegments[1]);
    if (
      !isSafeDatasetPathSegment(documentFolder) ||
      !isSafeDatasetPathSegment(pageFileName)
    ) {
      return null;
    }
    return { documentFolder, pageFileName };
  } catch {
    return null;
  }
}

export function isSafeDatasetPathSegment(value: string): boolean {
  return (
    value !== "" &&
    value !== "." &&
    value !== ".." &&
    !value.includes("/") &&
    !value.includes("\\") &&
    !value.includes("\0")
  );
}
