import { removeBoxesAndDanglingGraphReferences } from "$lib/annotation/graph-operations";
import type { AnnotationBox, AnnotationEditorSnapshot, AnnotationRelation } from "$lib/types/domain";

export function addEditorBox(snapshot: AnnotationEditorSnapshot, box: AnnotationBox): AnnotationEditorSnapshot {
  if (snapshot.boxes.some((item) => item.boxId === box.boxId)) return snapshot;
  return { ...snapshot, boxes: [...snapshot.boxes, structuredClone(box)] };
}

export function transformEditorBox(snapshot: AnnotationEditorSnapshot, boxId: string, xyxyNormalized: AnnotationBox["xyxyNormalized"]): AnnotationEditorSnapshot {
  if (!snapshot.boxes.some((box) => box.boxId === boxId)) return snapshot;
  return { ...snapshot, boxes: snapshot.boxes.map((box) => box.boxId === boxId ? { ...box, xyxyNormalized: [...xyxyNormalized] as AnnotationBox["xyxyNormalized"] } : box) };
}

export function removeEditorBoxes(snapshot: AnnotationEditorSnapshot, taskPageId: string, deletedBoxIds: ReadonlySet<string>): AnnotationEditorSnapshot {
  const samePageRelations = snapshot.relations.filter((relation) => relation.source.taskPageId === taskPageId && relation.target.taskPageId === taskPageId);
  const cleanup = removeBoxesAndDanglingGraphReferences({
    groups: snapshot.groups,
    edges: samePageRelations.map((relation) => ({
      edgeId: relation.relationId,
      relationTypeIds: relation.relationTypeIds,
      source: relation.source.nodeType === "box" ? { nodeType: "box", boxId: relation.source.nodeId } : { nodeType: "group", groupId: relation.source.nodeId },
      target: relation.target.nodeType === "box" ? { nodeType: "box", boxId: relation.target.nodeId } : { nodeType: "group", groupId: relation.target.nodeId }
    })),
    deletedBoxIds
  });
  const deletedGroupIds = new Set(cleanup.deletedGroups.map((group) => group.groupId));
  return {
    boxes: snapshot.boxes.filter((box) => !deletedBoxIds.has(box.boxId)),
    groups: cleanup.groups,
    relations: snapshot.relations.filter((relation) => ![relation.source, relation.target].some((node) => node.taskPageId === taskPageId && ((node.nodeType === "box" && deletedBoxIds.has(node.nodeId)) || (node.nodeType === "group" && deletedGroupIds.has(node.nodeId)))))
  };
}

export function removeEditorGroups(snapshot: AnnotationEditorSnapshot, taskPageId: string, requestedGroupIds: ReadonlySet<string>): AnnotationEditorSnapshot {
  const deletedGroupIds = new Set(requestedGroupIds);
  let groups = snapshot.groups.filter((group) => !deletedGroupIds.has(group.groupId));
  while (true) {
    groups = groups.map((group) => ({
      ...group,
      members: group.members
        .filter((member) => member.memberType !== "group" || !deletedGroupIds.has(member.memberGroupId))
        .map((member, memberOrder) => ({ ...member, memberOrder }))
    }));
    const newlyEmpty = groups.filter((group) => group.members.length === 0).map((group) => group.groupId);
    if (newlyEmpty.length === 0) break;
    newlyEmpty.forEach((groupId) => deletedGroupIds.add(groupId));
    groups = groups.filter((group) => !deletedGroupIds.has(group.groupId));
  }
  return {
    ...snapshot,
    groups,
    relations: snapshot.relations.filter((relation) => ![relation.source, relation.target].some((node) => node.taskPageId === taskPageId && node.nodeType === "group" && deletedGroupIds.has(node.nodeId)))
  };
}

export function addEditorRelation(snapshot: AnnotationEditorSnapshot, relation: AnnotationRelation): AnnotationEditorSnapshot {
  if (snapshot.relations.some((item) => item.relationId === relation.relationId)) return snapshot;
  return { ...snapshot, relations: [...snapshot.relations, structuredClone(relation)] };
}

export function removeEditorRelation(snapshot: AnnotationEditorSnapshot, relationId: string): AnnotationEditorSnapshot {
  if (!snapshot.relations.some((relation) => relation.relationId === relationId)) return snapshot;
  return { ...snapshot, relations: snapshot.relations.filter((relation) => relation.relationId !== relationId) };
}
