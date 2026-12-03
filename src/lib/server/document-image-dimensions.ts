// 保存と書き出しの寸法は、画像ヘッダーから取得する。
import { imageSize } from "image-size";
import { readImageBytes, type ImageFetch } from "./image-source";

export type ImageDimensions = { width: number; height: number };
export class DocumentImageDimensionsError extends Error {
  constructor(public readonly code: "image_unavailable" | "image_too_large") {
    super("Document image dimensions could not be read.");
    this.name = "DocumentImageDimensionsError";
  }
}

export async function readDocumentImageDimensions(input: {
  imageReference: string;
  imageRootDirectory?: string;
  fetch: ImageFetch;
  allowedOrigin?: string;
}): Promise<ImageDimensions> {
  try {
    const result = await readImageBytes({
      ...input,
      imageFetchTimeoutMs: 10_000,
      imageMaxBytes: 50 * 1024 * 1024,
    });
    if (!result.ok) throw new DocumentImageDimensionsError(result.code);
    const size = imageSize(result.bytes);
    if (
      !["png", "jpg", "webp"].includes(size.type ?? "") ||
      !Number.isSafeInteger(size.width) ||
      size.width <= 0 ||
      !Number.isSafeInteger(size.height) ||
      size.height <= 0
    )
      throw new Error("Invalid image dimensions");
    // EXIFで縦横を交換する向きは、ブラウザの表示寸法に揃える。
    return size.orientation !== undefined &&
      size.orientation >= 5 &&
      size.orientation <= 8
      ? { width: size.height, height: size.width }
      : { width: size.width, height: size.height };
  } catch (caught) {
    if (caught instanceof DocumentImageDimensionsError) throw caught;
    throw new DocumentImageDimensionsError("image_unavailable");
  }
}
