import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  AnnotationBox,
  AnnotationGraphEdge,
  AnnotationGraphGroup,
} from "../../src/lib/types/domain";

export const annotationRoot = fileURLToPath(new URL("../../data/playwright-candidates", import.meta.url));

export const importSourceTestData = {
  id: "playwright-import-source",
  name: "playwright-import-source",
} as const;

export const candidateRoot = join(annotationRoot, importSourceTestData.id);

const previewBoxes: AnnotationBox[] = [
  {
    boxId: "import-preview-heading",
    xyxyNormalized: [0.12, 0.1, 0.88, 0.2],
    categoryIds: ["cat-title"],
    confidence: 0.96,
    text: "Imported preview heading",
  },
  {
    boxId: "import-preview-body",
    xyxyNormalized: [0.16, 0.3, 0.84, 0.78],
    categoryIds: ["cat-main-text"],
    confidence: 0.94,
    text: "Imported preview body",
  },
];

export const importSnapshotsTestData = [
  {
    pageIndex: 0,
    boxes: previewBoxes,
    groups: [] satisfies AnnotationGraphGroup[],
    edges: [] satisfies AnnotationGraphEdge[],
  },
  {
    pageIndex: 2,
    boxes: [
      {
        boxId: "import-page-three",
        xyxyNormalized: [0.2, 0.2, 0.8, 0.7],
        categoryIds: ["cat-photo"],
        confidence: 0.92,
        text: "Imported page three",
      },
    ] satisfies AnnotationBox[],
    groups: [] satisfies AnnotationGraphGroup[],
    edges: [] satisfies AnnotationGraphEdge[],
  },
] as const;
