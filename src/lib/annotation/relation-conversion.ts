import type { AnnotationGraphEdge, AnnotationRelation } from "$lib/types/domain";

export function promotePageEdges(taskPageId: string, edges: AnnotationGraphEdge[]): AnnotationRelation[] {
  return edges.map((edge) => ({
    relationId: edge.edgeId,
    relationTypeIds: [...edge.relationTypeIds],
    source: { taskPageId, nodeType: edge.source.nodeType, nodeId: edge.source.nodeType === "box" ? edge.source.boxId : edge.source.groupId },
    target: { taskPageId, nodeType: edge.target.nodeType, nodeId: edge.target.nodeType === "box" ? edge.target.boxId : edge.target.groupId }
  }));
}

export function projectSamePageRelations(taskPageId: string, relations: AnnotationRelation[]): AnnotationGraphEdge[] {
  return relations.filter((relation) => relation.source.taskPageId === taskPageId && relation.target.taskPageId === taskPageId).map((relation) => ({
    edgeId: relation.relationId,
    relationTypeIds: [...relation.relationTypeIds],
    source: relation.source.nodeType === "box" ? { nodeType: "box", boxId: relation.source.nodeId } : { nodeType: "group", groupId: relation.source.nodeId },
    target: relation.target.nodeType === "box" ? { nodeType: "box", boxId: relation.target.nodeId } : { nodeType: "group", groupId: relation.target.nodeId }
  }));
}
