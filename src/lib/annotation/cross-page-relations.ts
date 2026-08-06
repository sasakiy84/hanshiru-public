import type { AnnotationRelation } from "$lib/types/domain";

export type LocalCrossPageRelationCounts = {
  box: ReadonlyMap<string, number>;
  group: ReadonlyMap<string, number>;
};

export function countLocalCrossPageRelations(
  relations: readonly AnnotationRelation[],
  taskPageId: string | undefined,
): LocalCrossPageRelationCounts {
  const box = new Map<string, number>();
  const group = new Map<string, number>();
  if (taskPageId === undefined) return { box, group };

  for (const relation of relations) {
    if (relation.source.taskPageId === relation.target.taskPageId) continue;
    for (const endpoint of [relation.source, relation.target]) {
      if (endpoint.taskPageId !== taskPageId) continue;
      const counts = endpoint.nodeType === "box" ? box : group;
      counts.set(endpoint.nodeId, (counts.get(endpoint.nodeId) ?? 0) + 1);
    }
  }

  return { box, group };
}
