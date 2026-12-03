import { basePath } from "../../src/lib/server/base-path.js";
import type {
  AnnotationBox,
  AnnotationDocument,
  AnnotationGraphEdge,
  AnnotationGraphGroup,
} from "../../src/lib/types/domain";
import { documentTestData } from "./document";

export const annotationBoxesTestData: AnnotationBox[] = [
  {
    boxId: "box-title",
    xyxyNormalized: [0.1, 0.075, 0.9, 0.175],
    categoryIds: ["cat-title"],
    confidence: 1,
    text: "Fixture title",
  },
  {
    boxId: "box-left",
    xyxyNormalized: [0.1, 0.2625, 0.4, 0.7375],
    categoryIds: ["cat-main-text"],
    confidence: 0.99,
    text: "Left column",
  },
  {
    boxId: "box-right",
    xyxyNormalized: [0.6, 0.2625, 0.9, 0.7375],
    categoryIds: ["cat-photo", "cat-illustration"],
    confidence: 0.98,
    text: "Right column",
  },
  {
    boxId: "box-small",
    xyxyNormalized: [0.433333, 0.8, 0.566667, 0.9],
    categoryIds: [],
    confidence: 0.97,
    text: null,
  },
];

export const annotationGroupsTestData: AnnotationGraphGroup[] = [
  {
    groupId: "group-section",
    groupTypeIds: ["e2e-section"],
    members: [
      {
        memberId: "member-section-left",
        memberType: "box",
        memberBoxId: "box-left",
        memberOrder: 0,
      },
      {
        memberId: "member-section-right",
        memberType: "box",
        memberBoxId: "box-right",
        memberOrder: 1,
      },
    ],
  },
  {
    groupId: "group-nested",
    groupTypeIds: ["e2e-cluster"],
    members: [
      {
        memberId: "member-nested-title",
        memberType: "box",
        memberBoxId: "box-title",
        memberOrder: 0,
      },
      {
        memberId: "member-nested-section",
        memberType: "group",
        memberGroupId: "group-section",
        memberOrder: 1,
      },
    ],
  },
];

export const annotationEdgesTestData: AnnotationGraphEdge[] = [
  {
    edgeId: "edge-reading-order",
    relationTypeIds: ["e2e-reading-order"],
    source: { nodeType: "box", boxId: "box-title" },
    target: { nodeType: "group", groupId: "group-section" },
  },
];

function annotationDocument(
  pageIndex: number,
  graph: Pick<AnnotationDocument, "groups" | "edges">,
): AnnotationDocument {
  const pageFileName = documentTestData.pageFileNames[pageIndex];
  return {
    documentFolder: documentTestData.folderName,
    pageFileName,
    imageUrl: `${basePath}/media/documents/${documentTestData.folderName}/${pageFileName}`,
    imageWidth: documentTestData.imageWidth,
    imageHeight: documentTestData.imageHeight,
    boxes: annotationBoxesTestData,
    ...graph,
  };
}

export const graphAnnotationTestData = annotationDocument(0, {
  groups: annotationGroupsTestData,
  edges: annotationEdgesTestData,
});
export const boxesAnnotationTestData = annotationDocument(1, {
  groups: [],
  edges: [],
});

export const savedAnnotationsTestData = [
  graphAnnotationTestData,
  boxesAnnotationTestData,
];
