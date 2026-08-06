import { error } from "@sveltejs/kit";
import { maximumGroupNestingDepth, nodeKey } from "$lib/annotation/graph-operations";
import type { AnnotationBox, AnnotationGraphEdge, AnnotationGraphGroup, AnnotationGraphGroupMember, AnnotationGraphNode } from "$lib/types/domain";

export function normalizeGraphForSave(input: { boxes: AnnotationBox[]; groups?: AnnotationGraphGroup[]; edges?: AnnotationGraphEdge[]; relationTypeIds: string[]; groupTypeIds: string[] }): { groups: AnnotationGraphGroup[]; edges: AnnotationGraphEdge[] } {
  const boxIds = new Set(input.boxes.map((box: AnnotationBox) => box.boxId));
  const groupIds = new Set<string>();
  const groups = (input.groups ?? []).map((group: AnnotationGraphGroup, groupIndex: number): AnnotationGraphGroup => {
    if (group.groupId.trim() === "") throw error(400, { message: "Group id is required." });
    if (groupIds.has(group.groupId)) throw error(400, { message: "Duplicate group id." });
    const groupTypeIds = normalizeGraphTypeIds(group.groupTypeIds, input.groupTypeIds, "Group type was not found.");
    groupIds.add(group.groupId);
    const members = normalizeGroupMembers(group.members, groupIndex);
    if (members.length === 0) throw error(400, { message: "Group members are required." });
    return { groupId: group.groupId, groupTypeIds, members };
  });

  // group 一覧を作ってから member 参照を検証する。入れ子 group は自分より後に現れることがある。
  for (const group of groups) {
    for (const member of group.members) {
      if (member.memberType === "box" && !boxIds.has(member.memberBoxId)) throw error(400, { message: "Group member box was not found." });
      if (member.memberType === "group") {
        if (member.memberGroupId === group.groupId) throw error(400, { message: "Group cannot contain itself." });
        if (!groupIds.has(member.memberGroupId)) throw error(400, { message: "Group member group was not found." });
      }
    }
  }
  assertGroupNesting(groups);

  const edgeKeys = new Set<string>();
  const edgeIds = new Set<string>();
  const edges = (input.edges ?? []).map((edge: AnnotationGraphEdge): AnnotationGraphEdge => {
    if (edge.edgeId.trim() === "") throw error(400, { message: "Edge id is required." });
    if (edgeIds.has(edge.edgeId)) throw error(400, { message: "Duplicate edge id." });
    const relationTypeIds = normalizeGraphTypeIds(edge.relationTypeIds, input.relationTypeIds, "Relation type was not found.");
    assertNodeExists(edge.source, boxIds, groupIds, "Source node was not found.");
    assertNodeExists(edge.target, boxIds, groupIds, "Target node was not found.");
    if (nodeKey(edge.source) === nodeKey(edge.target)) throw error(400, { message: "Edge endpoints must be different." });
    const key = `${nodeKey(edge.source)}>${nodeKey(edge.target)}>${relationTypeIds.join("|")}`;
    if (edgeKeys.has(key)) throw error(400, { message: "Duplicate edge." });
    edgeIds.add(edge.edgeId);
    edgeKeys.add(key);
    return { ...edge, relationTypeIds };
  });

  return { groups, edges };
}

function normalizeGraphTypeIds(typeIds: string[], orderedTypeIds: string[], notFoundMessage: string): string[] {
  const validTypeIds = new Set(orderedTypeIds);
  const normalized: string[] = [];
  for (const typeId of typeIds) {
    const trimmed = typeId.trim();
    if (trimmed === "" || normalized.includes(trimmed)) continue;
    if (!validTypeIds.has(trimmed)) throw error(400, { message: notFoundMessage });
    normalized.push(trimmed);
  }
  return orderedTypeIds.filter((typeId: string) => normalized.includes(typeId));
}

export function areAnnotationGraphGroupsEquivalent(left: AnnotationGraphGroup[], right: AnnotationGraphGroup[]): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function areAnnotationGraphEdgesEquivalent(left: AnnotationGraphEdge[], right: AnnotationGraphEdge[]): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function normalizeGroupMembers(members: AnnotationGraphGroupMember[], groupIndex: number): AnnotationGraphGroupMember[] {
  // member order を現在の配列順に揃え、同じ box/group を同一 group に重複登録できないようにする。
  const memberKeys = new Set<string>();
  return members.map((member: AnnotationGraphGroupMember, memberIndex: number): AnnotationGraphGroupMember => {
    const fallbackMemberId = `g${groupIndex}-m${memberIndex}`;
    const normalized = member.memberType === "box"
      ? { memberId: member.memberId || fallbackMemberId, memberType: "box" as const, memberBoxId: member.memberBoxId, memberOrder: memberIndex }
      : { memberId: member.memberId || fallbackMemberId, memberType: "group" as const, memberGroupId: member.memberGroupId, memberOrder: memberIndex };
    const key = normalized.memberType === "box" ? `box:${normalized.memberBoxId}` : `group:${normalized.memberGroupId}`;
    if (memberKeys.has(key)) throw error(400, { message: "Duplicate group member." });
    memberKeys.add(key);
    return normalized;
  });
}

// 保存時にも循環と過深な入れ子を検査し、UI 以外の API 呼び出しで壊れた graph が入らないようにする。
function assertGroupNesting(groups: AnnotationGraphGroup[]): void {
  // group id の map を作って全 group を起点に DFS し、保存できない入れ子構造を検出する。
  const groupsById = new Map(groups.map((group: AnnotationGraphGroup) => [group.groupId, group]));
  for (const group of groups) {
    visitGroup(group.groupId, groupsById, new Set<string>(), 1);
  }
}

function visitGroup(groupId: string, groupsById: Map<string, AnnotationGraphGroup>, visiting: Set<string>, depth: number): void {
  // group member を深さ優先でたどり、循環と最大深さ超過を API 保存時の 400 に変換する。
  if (depth > maximumGroupNestingDepth) throw error(400, { message: "Group nesting depth is too deep." });
  if (visiting.has(groupId)) throw error(400, { message: "Group membership has a cycle." });
  const group = groupsById.get(groupId);
  if (group === undefined) return;
  const nextVisiting = new Set(visiting);
  nextVisiting.add(groupId);
  for (const member of group.members) {
    if (member.memberType === "group") visitGroup(member.memberGroupId, groupsById, nextVisiting, depth + 1);
  }
}

function assertNodeExists(node: AnnotationGraphNode, boxIds: Set<string>, groupIds: Set<string>, message: string): void {
  if (node.nodeType === "box" && !boxIds.has(node.boxId)) throw error(400, { message });
  if (node.nodeType === "group" && !groupIds.has(node.groupId)) throw error(400, { message });
}
