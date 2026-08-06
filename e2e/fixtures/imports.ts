import type {
  AnnotationBox,
  AnnotationGraphEdge,
  AnnotationGraphGroup,
} from "../../src/lib/types/domain";

export const importSourceTestData = {
  id: "playwright-import-source",
  name: "Playwright import source",
  parserType: "saved_payload",
  description: "Playwright E2E import snapshots",
} as const;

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

const previewGroups: AnnotationGraphGroup[] = [
  {
    groupId: "import-preview-group",
    groupTypeIds: ["e2e-section"],
    members: previewBoxes.map((box, index) => ({
      memberId: `import-preview-member-${index + 1}`,
      memberType: "box" as const,
      memberBoxId: box.boxId,
      memberOrder: index,
    })),
  },
];

const previewEdges: AnnotationGraphEdge[] = [
  {
    edgeId: "import-preview-edge",
    relationTypeIds: ["e2e-reading-order"],
    source: { nodeType: "box", boxId: previewBoxes[0].boxId },
    target: { nodeType: "box", boxId: previewBoxes[1].boxId },
  },
];

export const importSnapshotsTestData = [
  {
    pageIndex: 0,
    sourceFilePath: "001-import.json",
    boxes: previewBoxes,
    groups: previewGroups,
    edges: previewEdges,
  },
  {
    pageIndex: 2,
    sourceFilePath: "003-import.json",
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
