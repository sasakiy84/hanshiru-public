import { basePath } from "./base-path.js";
import { realpathSync, statSync } from "node:fs";
import { extname, isAbsolute, relative, resolve } from "node:path";

export const defaultImageRoot = "data/images";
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

export function configuredImageRoot(): string {
  return process.env.HANSHIRU_IMAGE_ROOT?.trim() || defaultImageRoot;
}

export function resolveImageRoot(): string {
  return resolve(configuredImageRoot());
}

export function resolveDatasetImageFile(
  documentFolder: string,
  pageFileName: string,
  imageRootDirectory: string = resolveImageRoot(),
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
    const imageRoot = realpathSync(resolve(imageRootDirectory));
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
  const prefix = `${basePath}${protectedDocumentImageBaseUrl}/`;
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
