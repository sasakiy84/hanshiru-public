import { describe, expect, it } from "vitest";
import {
  buildGroupBounds,
  canAddGroupMember,
  canCreateGroupWithMembers,
  nodeCenter,
  removeBoxesAndDanglingGraphReferences,
  retrieveGroupMemberBoxIds,
} from "../src/lib/annotation/graph-operations";
import type {
  AnnotationBox,
  AnnotationGraphEdge,
  AnnotationGraphGroup,
} from "../src/lib/types/domain";

const boxes: AnnotationBox[] = [
  {
    boxId: "b1",
    xyxyNormalized: [0.1, 0.2, 0.2, 0.3],
    categoryIds: [],
    confidence: 1,
    text: null,
  },
  {
    boxId: "b2",
    xyxyNormalized: [0.4, 0.5, 0.6, 0.7],
    categoryIds: [],
    confidence: 1,
    text: null,
  },
];

function group(
  groupId: string,
  members: AnnotationGraphGroup["members"],
): AnnotationGraphGroup {
  return { groupId, groupTypeIds: ["gt"], members };
}

describe("annotation graph operations", () => {
  it("allows adding a group member when it does not create a cycle or depth overflow", () => {
    const groups = [
      group("g1", [
        {
          memberId: "m1",
          memberType: "box",
          memberBoxId: "b1",
          memberOrder: 0,
        },
      ]),
      group("g2", [
        {
          memberId: "m2",
          memberType: "box",
          memberBoxId: "b2",
          memberOrder: 0,
        },
      ]),
    ];

    expect(canAddGroupMember(groups, "g1", "g2")).toBe(true);
  });

  it("rejects group membership that points to itself or creates a cycle", () => {
    const groups = [
      group("g1", [
        {
          memberId: "m1",
          memberType: "group",
          memberGroupId: "g2",
          memberOrder: 0,
        },
      ]),
      group("g2", [
        {
          memberId: "m2",
          memberType: "box",
          memberBoxId: "b1",
          memberOrder: 0,
        },
      ]),
    ];

    expect(canAddGroupMember(groups, "g1", "g1")).toBe(false);
    expect(canAddGroupMember(groups, "g2", "g1")).toBe(false);
  });

  it("rejects group membership that would exceed the nesting depth limit", () => {
    const groups = [
      group("g1", [
        {
          memberId: "m1",
          memberType: "group",
          memberGroupId: "g2",
          memberOrder: 0,
        },
      ]),
      group("g2", [
        {
          memberId: "m2",
          memberType: "group",
          memberGroupId: "g3",
          memberOrder: 0,
        },
      ]),
      group("g3", [
        {
          memberId: "m3",
          memberType: "group",
          memberGroupId: "g4",
          memberOrder: 0,
        },
      ]),
      group("g4", [
        {
          memberId: "m4",
          memberType: "box",
          memberBoxId: "b1",
          memberOrder: 0,
        },
      ]),
      group("g5", [
        {
          memberId: "m5",
          memberType: "box",
          memberBoxId: "b2",
          memberOrder: 0,
        },
      ]),
    ];

    expect(canAddGroupMember(groups, "g4", "g5")).toBe(false);
  });

  it("rejects a new wrapper group that would create a fifth nesting level", () => {
    const groups = [
      group("g1", [
        {
          memberId: "m1",
          memberType: "group",
          memberGroupId: "g2",
          memberOrder: 0,
        },
      ]),
      group("g2", [
        {
          memberId: "m2",
          memberType: "group",
          memberGroupId: "g3",
          memberOrder: 0,
        },
      ]),
      group("g3", [
        {
          memberId: "m3",
          memberType: "group",
          memberGroupId: "g4",
          memberOrder: 0,
        },
      ]),
      group("g4", [
        {
          memberId: "m4",
          memberType: "box",
          memberBoxId: "b1",
          memberOrder: 0,
        },
      ]),
    ];

    expect(canCreateGroupWithMembers(groups, ["g1"])).toBe(false);
    expect(canCreateGroupWithMembers(groups, ["g4"])).toBe(true);
  });

  it("collects nested member box ids once", () => {
    const groups = [
      group("g1", [
        {
          memberId: "m1",
          memberType: "box",
          memberBoxId: "b1",
          memberOrder: 0,
        },
        {
          memberId: "m2",
          memberType: "group",
          memberGroupId: "g2",
          memberOrder: 1,
        },
      ]),
      group("g2", [
        {
          memberId: "m3",
          memberType: "box",
          memberBoxId: "b1",
          memberOrder: 0,
        },
        {
          memberId: "m4",
          memberType: "box",
          memberBoxId: "b2",
          memberOrder: 1,
        },
      ]),
    ];

    expect(retrieveGroupMemberBoxIds(groups, groups[0])).toEqual(["b1", "b2"]);
  });

  it("builds padded bounds for boxes and nested groups", () => {
    const groups = [
      group("g1", [
        {
          memberId: "m1",
          memberType: "box",
          memberBoxId: "b1",
          memberOrder: 0,
        },
      ]),
      group("g2", [
        {
          memberId: "m2",
          memberType: "group",
          memberGroupId: "g1",
          memberOrder: 0,
        },
        {
          memberId: "m3",
          memberType: "box",
          memberBoxId: "b2",
          memberOrder: 1,
        },
      ]),
    ];

    const bounds = buildGroupBounds(boxes, groups, {
      width: 1000,
      height: 500,
    });

    expect(bounds.get("g1")).toEqual({ x: 92, y: 92, width: 116, height: 66 });
    expect(bounds.get("g2")).toEqual({ x: 84, y: 84, width: 524, height: 274 });
    expect(
      nodeCenter({ nodeType: "group", groupId: "g2" }, boxes, bounds, {
        width: 1000,
        height: 500,
      }),
    ).toEqual({ x: 346, y: 221 });
    expect(
      nodeCenter({ nodeType: "box", boxId: "b2" }, boxes, bounds, {
        width: 1000,
        height: 500,
      }),
    ).toEqual({ x: 500, y: 300 });
  });

  it("recursively removes empty groups and every edge or parent member that references them", () => {
    const groups = [
      group("child", [
        {
          memberId: "child-b1",
          memberType: "box",
          memberBoxId: "b1",
          memberOrder: 0,
        },
      ]),
      group("parent", [
        {
          memberId: "parent-child",
          memberType: "group",
          memberGroupId: "child",
          memberOrder: 0,
        },
      ]),
      group("survivor", [
        {
          memberId: "survivor-parent",
          memberType: "group",
          memberGroupId: "parent",
          memberOrder: 0,
        },
        {
          memberId: "survivor-b2",
          memberType: "box",
          memberBoxId: "b2",
          memberOrder: 1,
        },
      ]),
    ];
    const edges: AnnotationGraphEdge[] = [
      {
        edgeId: "to-child",
        relationTypeIds: ["rel"],
        source: { nodeType: "box", boxId: "b2" },
        target: { nodeType: "group", groupId: "child" },
      },
      {
        edgeId: "to-parent",
        relationTypeIds: ["rel"],
        source: { nodeType: "box", boxId: "b2" },
        target: { nodeType: "group", groupId: "parent" },
      },
      {
        edgeId: "to-survivor",
        relationTypeIds: ["rel"],
        source: { nodeType: "box", boxId: "b2" },
        target: { nodeType: "group", groupId: "survivor" },
      },
    ];

    const result = removeBoxesAndDanglingGraphReferences({
      groups,
      edges,
      deletedBoxIds: new Set(["b1"]),
    });

    expect(result.groups).toEqual([
      group("survivor", [
        {
          memberId: "survivor-b2",
          memberType: "box",
          memberBoxId: "b2",
          memberOrder: 0,
        },
      ]),
    ]);
    expect(result.edges).toEqual([edges[2]]);
    expect(result.deletedGroups).toEqual([groups[0], groups[1]]);
    expect(result.deletedEdges).toEqual([edges[0], edges[1]]);
    expect(result.memberChanges).toEqual([
      {
        groupId: "survivor",
        beforeMembers: groups[2].members,
        afterMembers: result.groups[0].members,
      },
    ]);
  });
});
