// Cross-page Relationの両endpointをcropし、VLMへ一度だけ渡すPNGをメモリ上で合成する。
import {
  createCanvas,
  loadImage,
  type Canvas,
  type CanvasRenderingContext2D,
} from "canvas";
import {
  buildGroupBounds,
  retrieveGroupMemberBoxIds,
  type GraphRect,
} from "$lib/annotation/graph-operations";
import {
  readImageBytes,
  type ImageFetch,
} from "$lib/server/image-source";
import type {
  AnnotationBox,
  AnnotationCategory,
  AnnotationGraphGroup,
  AnnotationNodeRef,
  VlmCrossPageGraphTypePromptNode,
  VlmGraphTypePromptNode,
  VlmGraphTypePromptTarget,
} from "$lib/types/domain";

export type VlmCrossPageRelationImageEndpoint = {
  taskPageId: string;
  pageLabel: string;
  imageReference: string;
  node: AnnotationNodeRef;
  boxes: AnnotationBox[];
  groups: AnnotationGraphGroup[];
};

export type VlmCrossPageRelationImageOptions = {
  relationId: string;
  source: VlmCrossPageRelationImageEndpoint;
  target: VlmCrossPageRelationImageEndpoint;
  categories: AnnotationCategory[];
  fetch: ImageFetch;
  imageRootDirectory?: string;
  imageFetchTimeoutMs: number;
  imageMaxBytes: number;
};

export type VlmCrossPageRelationImageResult =
  | {
      ok: true;
      imagePngBase64: string;
      target: Extract<
        VlmGraphTypePromptTarget,
        { kind: "crossPageRelation" }
      >;
    }
  | {
      ok: false;
      code: "image_unavailable" | "image_too_large";
      reason: string;
    };

const maximumDecodedPixels = 50_000_000;
const maximumCompositeDimension = 2048;
const maximumCompositePixels = maximumCompositeDimension ** 2;
const maximumPngBytes = 3 * 1024 * 1024;
const panelGap = 24;
const panelHeaderHeight = 48;
const minimumPaddingPx = 32;
const maximumPaddingPx = 240;
const maximumPanelWidth = Math.floor(
  (maximumCompositeDimension - panelGap) / 2,
);
const maximumPanelContentHeight =
  maximumCompositeDimension - panelHeaderHeight;

type EndpointCrop = {
  canvas: Canvas;
  node: VlmCrossPageGraphTypePromptNode;
  inputByteLength: number;
  decodedPixels: number;
};

export async function buildVlmCrossPageRelationImage(
  input: VlmCrossPageRelationImageOptions,
): Promise<VlmCrossPageRelationImageResult> {
  if (
    input.source.taskPageId !== input.source.node.taskPageId ||
    input.target.taskPageId !== input.target.node.taskPageId ||
    input.source.taskPageId === input.target.taskPageId
  ) {
    return {
      ok: false,
      code: "image_unavailable",
      reason: "Cross-page endpoints are invalid.",
    };
  }

  const source = await buildEndpointCrop({
    endpoint: input.source,
    endpointLabel: "source",
    color: "#dc2626",
    categories: input.categories,
    fetch: input.fetch,
    imageRootDirectory: input.imageRootDirectory,
    imageFetchTimeoutMs: input.imageFetchTimeoutMs,
    imageMaxBytes: input.imageMaxBytes,
    decodedPixelBudget: maximumDecodedPixels,
  });
  if (!source.ok) return source;

  const remainingBytes = input.imageMaxBytes - source.crop.inputByteLength;
  if (remainingBytes <= 0) {
    return {
      ok: false,
      code: "image_too_large",
      reason: "Combined image files are too large.",
    };
  }
  const target = await buildEndpointCrop({
    endpoint: input.target,
    endpointLabel: "target",
    color: "#2563eb",
    categories: input.categories,
    fetch: input.fetch,
    imageRootDirectory: input.imageRootDirectory,
    imageFetchTimeoutMs: input.imageFetchTimeoutMs,
    imageMaxBytes: remainingBytes,
    decodedPixelBudget: maximumDecodedPixels - source.crop.decodedPixels,
  });
  if (!target.ok) {
    return target.code === "image_too_large"
      ? {
          ok: false,
          code: "image_too_large",
          reason:
            target.reason === "Decoded image pixel count is too large."
              ? "Combined decoded pixel count is too large."
              : "Combined image files are too large.",
        }
      : target;
  }

  const outputWidth =
    source.crop.canvas.width + panelGap + target.crop.canvas.width;
  const outputHeight =
    panelHeaderHeight +
    Math.max(source.crop.canvas.height, target.crop.canvas.height);
  if (
    outputWidth > maximumCompositeDimension ||
    outputHeight > maximumCompositeDimension ||
    outputWidth * outputHeight > maximumCompositePixels
  ) {
    return {
      ok: false,
      code: "image_too_large",
      reason: "Composite image dimensions are too large.",
    };
  }

  const canvas = createCanvas(outputWidth, outputHeight);
  const context = canvas.getContext("2d");
  context.fillStyle = "#e2e8f0";
  context.fillRect(0, 0, outputWidth, outputHeight);
  drawPanel(
    context,
    source.crop.canvas,
    0,
    input.source.pageLabel,
    "SOURCE",
    "#991b1b",
  );
  const targetOffsetX = source.crop.canvas.width + panelGap;
  drawPanel(
    context,
    target.crop.canvas,
    targetOffsetX,
    input.target.pageLabel,
    "TARGET",
    "#1e3a8a",
  );

  const png = canvas.toBuffer("image/png");
  if (png.byteLength > maximumPngBytes) {
    return {
      ok: false,
      code: "image_too_large",
      reason: "Generated composite image is too large.",
    };
  }

  return {
    ok: true,
    imagePngBase64: png.toString("base64"),
    target: {
      kind: "crossPageRelation",
      relationId: input.relationId,
      sourceNode: offsetPromptNode(
        source.crop.node,
        0,
        panelHeaderHeight,
      ),
      targetNode: offsetPromptNode(
        target.crop.node,
        targetOffsetX,
        panelHeaderHeight,
      ),
    },
  };
}

async function buildEndpointCrop(input: {
  endpoint: VlmCrossPageRelationImageEndpoint;
  endpointLabel: "source" | "target";
  color: string;
  categories: AnnotationCategory[];
  fetch: ImageFetch;
  imageRootDirectory?: string;
  imageFetchTimeoutMs: number;
  imageMaxBytes: number;
  decodedPixelBudget: number;
}): Promise<
  | { ok: true; crop: EndpointCrop }
  | {
      ok: false;
      code: "image_unavailable" | "image_too_large";
      reason: string;
    }
> {
  const imageBytes = await readImageBytes({
    imageReference: input.endpoint.imageReference,
    fetch: input.fetch,
    imageRootDirectory: input.imageRootDirectory,
    imageFetchTimeoutMs: input.imageFetchTimeoutMs,
    imageMaxBytes: input.imageMaxBytes,
  });
  if (!imageBytes.ok) return imageBytes;

  let image: Awaited<ReturnType<typeof loadImage>>;
  try {
    image = await loadImage(imageBytes.bytes);
  } catch {
    return {
      ok: false,
      code: "image_unavailable",
      reason: "Image could not be decoded.",
    };
  }
  const decodedPixels = image.width * image.height;
  if (decodedPixels > input.decodedPixelBudget) {
    return {
      ok: false,
      code: "image_too_large",
      reason: "Decoded image pixel count is too large.",
    };
  }

  const groupBounds = buildGroupBounds(
    input.endpoint.boxes,
    input.endpoint.groups,
    { width: image.width, height: image.height },
  );
  const nodeRect = endpointNodeRect(
    input.endpoint.node,
    input.endpoint.boxes,
    groupBounds,
    image.width,
    image.height,
  );
  if (nodeRect === null) {
    return {
      ok: false,
      code: "image_unavailable",
      reason: "Relation endpoint could not be resolved.",
    };
  }
  const cropRect = buildCropRect(nodeRect, image.width, image.height);
  const scale = Math.min(
    1,
    maximumPanelWidth / cropRect.width,
    maximumPanelContentHeight / cropRect.height,
  );
  const outputWidth = Math.max(1, Math.round(cropRect.width * scale));
  const outputHeight = Math.max(1, Math.round(cropRect.height * scale));
  const canvas = createCanvas(outputWidth, outputHeight);
  const context = canvas.getContext("2d");
  context.drawImage(
    image,
    cropRect.x,
    cropRect.y,
    cropRect.width,
    cropRect.height,
    0,
    0,
    outputWidth,
    outputHeight,
  );
  const xyxyInCrop = scaleRectToCrop(nodeRect, cropRect, scale);
  drawLabeledRect(context, xyxyInCrop, input.color, input.endpointLabel);
  const promptNode = buildPromptNode(
    input.endpoint,
    input.endpointLabel,
    xyxyInCrop,
    input.categories,
  );
  if (promptNode === null) {
    return {
      ok: false,
      code: "image_unavailable",
      reason: "Relation endpoint metadata could not be resolved.",
    };
  }
  return {
    ok: true,
    crop: {
      canvas,
      node: promptNode,
      inputByteLength: imageBytes.bytes.byteLength,
      decodedPixels,
    },
  };
}

function endpointNodeRect(
  node: AnnotationNodeRef,
  boxes: AnnotationBox[],
  groupBounds: ReadonlyMap<string, GraphRect>,
  imageWidth: number,
  imageHeight: number,
): GraphRect | null {
  if (node.nodeType === "group") {
    return groupBounds.get(node.nodeId) ?? null;
  }
  const box = boxes.find((item) => item.boxId === node.nodeId);
  if (box === undefined) return null;
  const [x1, y1, x2, y2] = box.xyxyNormalized;
  const left = Math.min(x1, x2) * imageWidth;
  const top = Math.min(y1, y2) * imageHeight;
  const right = Math.max(x1, x2) * imageWidth;
  const bottom = Math.max(y1, y2) * imageHeight;
  return {
    x: left,
    y: top,
    width: Math.max(1, right - left),
    height: Math.max(1, bottom - top),
  };
}

function buildCropRect(
  rect: GraphRect,
  imageWidth: number,
  imageHeight: number,
): GraphRect {
  const padding = Math.min(
    maximumPaddingPx,
    Math.max(minimumPaddingPx, Math.max(rect.width, rect.height) * 0.35),
  );
  const x = Math.max(0, rect.x - padding);
  const y = Math.max(0, rect.y - padding);
  const right = Math.min(imageWidth, rect.x + rect.width + padding);
  const bottom = Math.min(imageHeight, rect.y + rect.height + padding);
  return {
    x,
    y,
    width: Math.max(1, right - x),
    height: Math.max(1, bottom - y),
  };
}

function scaleRectToCrop(
  rect: GraphRect,
  crop: GraphRect,
  scale: number,
): [number, number, number, number] {
  return [
    Math.round((rect.x - crop.x) * scale),
    Math.round((rect.y - crop.y) * scale),
    Math.round((rect.x + rect.width - crop.x) * scale),
    Math.round((rect.y + rect.height - crop.y) * scale),
  ];
}

function buildPromptNode(
  endpoint: VlmCrossPageRelationImageEndpoint,
  label: "source" | "target",
  xyxyInCrop: [number, number, number, number],
  categories: AnnotationCategory[],
): VlmCrossPageGraphTypePromptNode | null {
  let node: VlmGraphTypePromptNode;
  if (endpoint.node.nodeType === "box") {
    const box = endpoint.boxes.find(
      (item) => item.boxId === endpoint.node.nodeId,
    );
    if (box === undefined) return null;
    node = {
      nodeType: "box",
      boxId: box.boxId,
      label,
      xyxyInCrop,
      text: truncateText(box.text),
      categoryNames: box.categoryIds
        .map(
          (categoryId): string | null =>
            categories.find((category) => category.id === categoryId)?.name ??
            null,
        )
        .filter((name): name is string => name !== null),
    };
  } else {
    const group = endpoint.groups.find(
      (item) => item.groupId === endpoint.node.nodeId,
    );
    if (group === undefined) return null;
    node = {
      nodeType: "group",
      groupId: group.groupId,
      label,
      xyxyInCrop,
      memberBoxIds: retrieveGroupMemberBoxIds(endpoint.groups, group),
    };
  }
  return {
    ...node,
    taskPageId: endpoint.taskPageId,
    pageLabel: endpoint.pageLabel,
  };
}

function drawPanel(
  context: CanvasRenderingContext2D,
  panel: Canvas,
  offsetX: number,
  pageLabel: string,
  endpointLabel: "SOURCE" | "TARGET",
  color: string,
): void {
  context.fillStyle = color;
  context.fillRect(offsetX, 0, panel.width, panelHeaderHeight);
  context.fillStyle = "#ffffff";
  context.font = "bold 18px sans-serif";
  context.fillText(endpointLabel, offsetX + 12, 20);
  context.font = "14px sans-serif";
  context.fillText(truncateLabel(pageLabel, 52), offsetX + 12, 39);
  context.drawImage(panel, offsetX, panelHeaderHeight);
}

function drawLabeledRect(
  context: CanvasRenderingContext2D,
  rect: [number, number, number, number],
  color: string,
  label: string,
): void {
  const [x1, y1, x2, y2] = rect;
  context.save();
  context.strokeStyle = color;
  context.lineWidth = 4;
  context.strokeRect(x1, y1, Math.max(1, x2 - x1), Math.max(1, y2 - y1));
  context.fillStyle = color;
  context.fillRect(x1, Math.max(0, y1 - 24), Math.max(68, label.length * 10), 24);
  context.fillStyle = "#ffffff";
  context.font = "16px sans-serif";
  context.fillText(label, x1 + 6, Math.max(16, y1 - 7));
  context.restore();
}

function offsetPromptNode(
  node: VlmCrossPageGraphTypePromptNode,
  offsetX: number,
  offsetY: number,
): VlmCrossPageGraphTypePromptNode {
  const [x1, y1, x2, y2] = node.xyxyInCrop;
  return {
    ...node,
    xyxyInCrop: [
      x1 + offsetX,
      y1 + offsetY,
      x2 + offsetX,
      y2 + offsetY,
    ],
  };
}

function truncateText(text: string | null): string | null {
  if (text === null) return null;
  return text.length <= 500 ? text : text.slice(0, 500);
}

function truncateLabel(value: string, maximumLength: number): string {
  return value.length <= maximumLength
    ? value
    : `${value.slice(0, maximumLength - 1)}…`;
}
