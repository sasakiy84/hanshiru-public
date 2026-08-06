import { describe, expect, it } from "vitest";
import { addEditorBox, addEditorRelation, removeEditorBoxes, removeEditorGroups, removeEditorRelation, transformEditorBox } from "../src/lib/annotation/editor-transitions";
import type { AnnotationEditorSnapshot } from "../src/lib/types/domain";

const initial: AnnotationEditorSnapshot = {
  boxes: [{ boxId: "box", xyxyNormalized: [0.1, 0.1, 0.2, 0.2], categoryIds: [], confidence: 1, text: null }],
  groups: [{ groupId: "group", groupTypeIds: [], members: [{ memberId: "member", memberType: "box", memberBoxId: "box", memberOrder: 0 }] }],
  relations: [
    { relationId: "same", relationTypeIds: [], source: { taskPageId: "page", nodeType: "box", nodeId: "box" }, target: { taskPageId: "page", nodeType: "group", nodeId: "group" } },
    { relationId: "cross", relationTypeIds: [], source: { taskPageId: "page", nodeType: "box", nodeId: "box" }, target: { taskPageId: "remote", nodeType: "box", nodeId: "other" } }
  ]
};

describe("editor transitions", () => {
  it("adds and transforms a box without mutating the input", () => {
    const added = addEditorBox(initial, { boxId: "second", xyxyNormalized: [0.2, 0.2, 0.3, 0.3], categoryIds: [], confidence: 1, text: null });
    const transformed = transformEditorBox(added, "second", [0.3, 0.3, 0.4, 0.4]);
    expect(initial.boxes).toHaveLength(1);
    expect(transformed.boxes[1]?.xyxyNormalized).toEqual([0.3, 0.3, 0.4, 0.4]);
  });

  it("cascades a node deletion through empty groups and same/cross relations", () => {
    expect(removeEditorBoxes(initial, "page", new Set(["box"]))).toEqual({ boxes: [], groups: [], relations: [] });
  });

  it("adds and removes a unified relation", () => {
    const relation = { relationId: "reverse", relationTypeIds: [], source: { taskPageId: "remote", nodeType: "box" as const, nodeId: "other" }, target: { taskPageId: "page", nodeType: "box" as const, nodeId: "box" } };
    const added = addEditorRelation(initial, relation);
    expect(added.relations.at(-1)).toEqual(relation);
    expect(removeEditorRelation(added, "reverse").relations).toHaveLength(2);
  });

  it("cascades a group deletion through newly empty parent groups and relations", () => {
    const nested: AnnotationEditorSnapshot = {
      ...initial,
      groups: [
        initial.groups[0],
        { groupId: "parent", groupTypeIds: [], members: [{ memberId: "nested", memberType: "group", memberGroupId: "group", memberOrder: 0 }] }
      ],
      relations: [{ relationId: "parent-cross", relationTypeIds: [], source: { taskPageId: "page", nodeType: "group", nodeId: "parent" }, target: { taskPageId: "remote", nodeType: "box", nodeId: "other" } }]
    };

    const result = removeEditorGroups(nested, "page", new Set(["group"]));

    expect(result.groups).toEqual([]);
    expect(result.relations).toEqual([]);
    expect(nested.groups).toHaveLength(2);
  });
});
