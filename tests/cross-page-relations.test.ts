import { describe, expect, it } from "vitest";
import { countLocalCrossPageRelations } from "$lib/annotation/cross-page-relations";
import type { AnnotationRelation } from "$lib/types/domain";

describe("countLocalCrossPageRelations", () => {
  it("現在ページのboxとgroupごとにページ跨ぎRelation件数を数える", () => {
    const relations: AnnotationRelation[] = [
      {
        relationId: "relation-box-outbound",
        relationTypeIds: [],
        source: { taskPageId: "page-current", nodeType: "box", nodeId: "box-1" },
        target: { taskPageId: "page-other", nodeType: "box", nodeId: "box-2" },
      },
      {
        relationId: "relation-box-inbound",
        relationTypeIds: [],
        source: { taskPageId: "page-other", nodeType: "group", nodeId: "group-2" },
        target: { taskPageId: "page-current", nodeType: "box", nodeId: "box-1" },
      },
      {
        relationId: "relation-group",
        relationTypeIds: [],
        source: { taskPageId: "page-current", nodeType: "group", nodeId: "group-1" },
        target: { taskPageId: "page-other", nodeType: "box", nodeId: "box-3" },
      },
    ];

    const counts = countLocalCrossPageRelations(relations, "page-current");

    expect([...counts.box]).toEqual([["box-1", 2]]);
    expect([...counts.group]).toEqual([["group-1", 1]]);
  });

  it("同一ページRelationと現在ページに接続しないRelationを数えない", () => {
    const relations: AnnotationRelation[] = [
      {
        relationId: "relation-same-page",
        relationTypeIds: [],
        source: { taskPageId: "page-current", nodeType: "box", nodeId: "box-1" },
        target: { taskPageId: "page-current", nodeType: "group", nodeId: "group-1" },
      },
      {
        relationId: "relation-other-pages",
        relationTypeIds: [],
        source: { taskPageId: "page-other-1", nodeType: "box", nodeId: "box-2" },
        target: { taskPageId: "page-other-2", nodeType: "box", nodeId: "box-3" },
      },
    ];

    const counts = countLocalCrossPageRelations(relations, "page-current");

    expect([...counts.box]).toEqual([]);
    expect([...counts.group]).toEqual([]);
  });
});
