import { describe, expect, it, vi } from "vitest";
import { parseImportedAnnotationDocument, toImportSnapshotPayload } from "../src/lib/server/import-parsers";

describe("import parsers", () => {
  it("parses box_json into the common annotation document", () => {
    const document = parseImportedAnnotationDocument({ parserType: "box_json", documentFolder: "doc", pageFileName: "001.jpg", imageUrl: "/001.jpg", payload: { boxes: [{ boxId: "b1", xyxyNormalized: [0.2, 0.1, 0.3, 0.4], categoryIds: ["cat-title"] }] } });
    expect(document.boxes[0]?.boxId).toBe("b1");
  });

  it("keeps imageUrl out of import snapshot payload", () => {
    const payload = toImportSnapshotPayload({ documentFolder: "doc", pageFileName: "001.jpg", imageUrl: "/001.jpg", imageWidth: 100, imageHeight: 200, boxes: [], groups: [], edges: [] });
    expect("imageUrl" in payload).toBe(false);
  });

  it("parses saved_payload annotations and ignores relations", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const document = parseImportedAnnotationDocument({
        parserType: "saved_payload",
        documentFolder: "doc",
        pageFileName: "002.jpg",
        imageUrl: "/images/002.jpg",
        payload: {
          annotations: { boxes: [{ box_id: "legacy-box", xyxy_normalized: [0.4, 0.1, 0.2, 0.3], category_ids: ["cat-title"], text: "Title" }] },
          metadata: { imageWidth: 1200, imageHeight: 1800 },
          relations: [{ id: "unused" }]
        }
      });

      expect(document).toMatchObject({ documentFolder: "doc", pageFileName: "002.jpg", imageUrl: "/images/002.jpg", imageWidth: 1200, imageHeight: 1800 });
      expect(document.boxes).toEqual([{ boxId: "legacy-box", xyxyNormalized: [0.2, 0.1, 0.4, 0.3], categoryIds: ["cat-title"], confidence: 1, text: "Title" }]);
      expect(warn).toHaveBeenCalledWith("saved_payload relations are ignored in the initial rectangle annotation scope");
    } finally {
      warn.mockRestore();
    }
  });

  it("parses saved_payload class and conf fields from demo annotation files", () => {
    const document = parseImportedAnnotationDocument({
      parserType: "saved_payload",
      documentFolder: "doc",
      pageFileName: "003.jpg",
      imageUrl: "/images/003.jpg",
      payload: {
        annotations: { boxes: [{ xyxy_normalized: [0.1, 0.2, 0.3, 0.4], class: "plain text", conf: 0.75 }] },
        metadata: { imageWidth: 1000, imageHeight: 800 }
      }
    });

    expect(document.boxes[0]).toMatchObject({ xyxyNormalized: [0.1, 0.2, 0.3, 0.4], categoryIds: ["plain text"], confidence: 0.75 });
  });

  it("parses and normalizes saved_payload class arrays from demo annotation files", () => {
    const document = parseImportedAnnotationDocument({
      parserType: "saved_payload",
      documentFolder: "doc",
      pageFileName: "004.jpg",
      imageUrl: "/images/004.jpg",
      payload: {
        annotations: {
          boxes: [{ xyxy_normalized: [0.1, 0.2, 0.3, 0.4], class: [" title ", "mark", "title", "", 42] }]
        }
      }
    });

    expect(document.boxes[0]?.categoryIds).toEqual(["mark", "title"]);
  });

  it("parses saved_payload graph groups and edges from annotations", () => {
    const document = parseImportedAnnotationDocument({
      parserType: "saved_payload",
      documentFolder: "doc",
      pageFileName: "019-020.jpg",
      imageUrl: "/images/019-020.jpg",
      payload: {
        annotations: {
          boxes: [
            { box_id: "source-box", xyxy_normalized: [0.1, 0.1, 0.2, 0.2], class: "title" },
            { box_id: "target-box", xyxy_normalized: [0.3, 0.1, 0.4, 0.2], class: "plain text" }
          ],
          groups: [
            {
              group_id: "group-1",
              group_type_id: "demo-group-related-boxes",
              label: "lead",
              members: [{ member_id: "member-1", member_type: "box", member_box_id: "source-box", member_order: 0 }]
            }
          ],
          edges: [
            { edge_id: "edge-1", relation_type_id: "demo-relation-reading-order", source: { node_type: "group", group_id: "group-1" }, target: { node_type: "box", box_id: "target-box" } }
          ]
        },
        metadata: { imageWidth: 1000, imageHeight: 800 }
      }
    });

    expect(document.groups).toEqual([{ groupId: "group-1", groupTypeIds: ["demo-group-related-boxes"], members: [{ memberId: "member-1", memberType: "box", memberBoxId: "source-box", memberOrder: 0 }] }]);
    expect(document.edges).toEqual([{ edgeId: "edge-1", relationTypeIds: ["demo-relation-reading-order"], source: { nodeType: "group", groupId: "group-1" }, target: { nodeType: "box", boxId: "target-box" } }]);
  });

  it("normalizes stored snapshot fields and singular graph type ids", () => {
    const document = parseImportedAnnotationDocument({
      parserType: "saved_payload",
      documentFolder: "doc",
      pageFileName: "001.jpg",
      imageUrl: "/images/001.jpg",
      payload: {
        imageWidth: 1000,
        imageHeight: 2000,
        boxes: [{ boxId: "box-1", xyxyNormalized: [0.1, 0.2, 0.3, 0.4], categoryIds: ["cat-title"] }],
        groups: [{ groupId: "group-1", groupTypeId: "group-type-1", members: [{ memberId: "member-1", memberType: "box", memberBoxId: "box-1", memberOrder: 0 }] }],
        edges: [{ edgeId: "edge-1", relationTypeId: "relation-type-1", source: { nodeType: "group", groupId: "group-1" }, target: { nodeType: "box", boxId: "box-1" } }]
      }
    });

    expect(document).toMatchObject({ imageWidth: 1000, imageHeight: 2000 });
    expect(document.boxes).toEqual([{ boxId: "box-1", xyxyNormalized: [0.1, 0.2, 0.3, 0.4], categoryIds: ["cat-title"], confidence: 1, text: null }]);
    expect(document.groups[0]?.groupTypeIds).toEqual(["group-type-1"]);
    expect(document.edges[0]?.relationTypeIds).toEqual(["relation-type-1"]);
  });

  it("normalizes Azure layout boundingRegions from pixel coordinates", () => {
    const document = parseImportedAnnotationDocument({
      parserType: "azure_layout",
      documentFolder: "doc",
      pageFileName: "004.jpg",
      imageUrl: "/images/004.jpg",
      payload: {
        pages: [{ width: 200, height: 100 }],
        paragraphs: [{ content: "Body", boundingRegions: [{ pageNumber: 1, polygon: [20, 10, 80, 10, 80, 40, 20, 40] }] }],
        figures: [{ boundingRegions: [{ pageNumber: 1, polygon: [100, 20, 180, 20, 180, 90, 100, 90] }] }]
      }
    });

    expect(document).toMatchObject({ imageWidth: 200, imageHeight: 100 });
    expect(document.boxes).toEqual([
      { boxId: "figures-0", xyxyNormalized: [0.5, 0.2, 0.9, 0.9], categoryIds: ["cat-figure"], confidence: 1, text: null },
      { boxId: "paragraphs-0", xyxyNormalized: [0.1, 0.1, 0.4, 0.4], categoryIds: ["cat-paragraph"], confidence: 1, text: "Body" }
    ]);
  });
});
