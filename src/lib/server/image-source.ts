// 画像のlocal/remote読込でorigin・redirect・network・byte制約を共有する。
import { lookup } from "node:dns/promises";
import type { LookupAddress } from "node:dns";
import { readFileSync } from "node:fs";
import { isIP } from "node:net";
import {
  parseProtectedDocumentImageReference,
  resolveDatasetImageFile,
} from "$lib/server/dataset-files";
import { retrieveSetting } from "$lib/server/repositories/settings";

export type ImageFetch = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export type ImageSourceOptions = {
  imageReference: string;
  imageRootDirectory?: string;
  allowedOrigin?: string;
  fetch: ImageFetch;
  imageFetchTimeoutMs: number;
  imageMaxBytes: number;
};

export type ImageBytesResult =
  | { ok: true; bytes: Buffer }
  | {
      ok: false;
      code: "image_unavailable" | "image_too_large";
      reason: string;
    };

export async function readImageBytes(
  input: ImageSourceOptions,
): Promise<ImageBytesResult> {
  if (isAbsoluteHttpUrl(input.imageReference)) {
    return await fetchImageBytes(input);
  }
  return readStaticImageBytes(input.imageReference, input.imageMaxBytes, input.imageRootDirectory);
}

function readStaticImageBytes(
  imageReference: string,
  imageMaxBytes: number,
  imageRootDirectory?: string,
): ImageBytesResult {
  const imageLocation = parseProtectedDocumentImageReference(imageReference);
  if (imageLocation === null) {
    return {
      ok: false,
      code: "image_unavailable",
      reason: "Image path is invalid.",
    };
  }
  const imageFile = resolveDatasetImageFile(
    imageLocation.documentFolder,
    imageLocation.pageFileName,
    imageRootDirectory,
  );
  if (imageFile === null) {
    return {
      ok: false,
      code: "image_unavailable",
      reason: "Image file was not found.",
    };
  }
  if (imageFile.size > imageMaxBytes) return { ok: false, code: "image_too_large", reason: "Image file is too large." };
  const bytes = readFileSync(imageFile.path);
  if (bytes.byteLength > imageMaxBytes) {
    return {
      ok: false,
      code: "image_too_large",
      reason: "Image file is too large.",
    };
  }
  return { ok: true, bytes };
}

async function fetchImageBytes(
  input: ImageSourceOptions,
): Promise<ImageBytesResult> {
  let url = new URL(input.imageReference);
  const allowedOrigin = input.allowedOrigin ?? retrieveImageBaseOrigin();
  if (allowedOrigin === null || url.origin !== allowedOrigin) {
    return {
      ok: false,
      code: "image_unavailable",
      reason: "Image origin is not allowed.",
    };
  }
  for (let redirectCount = 0; redirectCount <= 1; redirectCount += 1) {
    const validation = await validatePublicHttpUrl(url, allowedOrigin);
    if (!validation.ok) return validation;
    const controller = new AbortController();
    const timeout = setTimeout(
      (): void => controller.abort(),
      input.imageFetchTimeoutMs,
    );
    let response: Response;
    try {
      response = await input.fetch(url, {
        redirect: "manual",
        signal: controller.signal,
      });
    } catch {
      clearTimeout(timeout);
      return {
        ok: false,
        code: "image_unavailable",
        reason: "Image could not be fetched.",
      };
    }
    clearTimeout(timeout);
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (location === null || redirectCount === 1) {
        return {
          ok: false,
          code: "image_unavailable",
          reason: "Image redirect is not allowed.",
        };
      }
      url = new URL(location, url);
      continue;
    }
    if (!response.ok) {
      return {
        ok: false,
        code: "image_unavailable",
        reason: "Image fetch failed.",
      };
    }
    const contentType = response.headers.get("content-type");
    if (contentType !== null && !allowedImageContentType(contentType)) {
      return {
        ok: false,
        code: "image_unavailable",
        reason: "Image content type is not allowed.",
      };
    }
    return await readLimitedResponseBytes(response, input.imageMaxBytes);
  }
  return {
    ok: false,
    code: "image_unavailable",
    reason: "Image redirect is not allowed.",
  };
}

async function readLimitedResponseBytes(
  response: Response,
  limitBytes: number,
): Promise<ImageBytesResult> {
  if (response.body === null) {
    return {
      ok: false,
      code: "image_unavailable",
      reason: "Image response body is empty.",
    };
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const next = await reader.read();
    if (next.done) break;
    total += next.value.byteLength;
    if (total > limitBytes) {
      return {
        ok: false,
        code: "image_too_large",
        reason: "Image response is too large.",
      };
    }
    chunks.push(next.value);
  }
  return { ok: true, bytes: Buffer.concat(chunks) };
}

async function validatePublicHttpUrl(
  url: URL,
  allowedOrigin: string,
): Promise<
  | { ok: true }
  | { ok: false; code: "image_unavailable"; reason: string }
> {
  if (
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    url.origin !== allowedOrigin
  ) {
    return {
      ok: false,
      code: "image_unavailable",
      reason: "Image URL is not allowed.",
    };
  }
  let addresses: LookupAddress[];
  try {
    addresses = await lookup(url.hostname, { all: true });
  } catch {
    return {
      ok: false,
      code: "image_unavailable",
      reason: "Image host could not be resolved.",
    };
  }
  if (addresses.some((address) => isPrivateAddress(address.address))) {
    return {
      ok: false,
      code: "image_unavailable",
      reason: "Image host is not allowed.",
    };
  }
  return { ok: true };
}

function retrieveImageBaseOrigin(): string | null {
  const imageBaseUrl = retrieveSetting("image_base_url", "");
  if (!isAbsoluteHttpUrl(imageBaseUrl)) return null;
  return new URL(imageBaseUrl).origin;
}

function isAbsoluteHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function allowedImageContentType(contentType: string): boolean {
  const type = contentType.split(";")[0].trim().toLowerCase();
  return (
    type === "image/png" || type === "image/jpeg" || type === "image/webp"
  );
}

function isPrivateAddress(address: string): boolean {
  if (isIP(address) === 4) {
    const parts = address.split(".").map((part) => Number(part));
    const [a, b] = parts;
    return (
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224 ||
      address === "0.0.0.0"
    );
  }
  const lower = address.toLowerCase();
  return (
    lower === "::1" ||
    lower.startsWith("fc") ||
    lower.startsWith("fd") ||
    lower.startsWith("fe80") ||
    lower === "::" ||
    lower.startsWith("ff")
  );
}
