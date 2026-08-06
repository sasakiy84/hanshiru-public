import { normalizeBoxesForSave } from "../../annotation/geometry";
import type { AnnotationDocument, AnnotationGraphEdge, AnnotationGraphGroup, AnnotationGraphGroupMember, AnnotationGraphNode } from "../../types/domain";
import type { ImportParserInput } from "./types";
import { assertRecord, parseBox, readArray, readNullableNumber, readString } from "./shared";

export function parseSavedPayloadToAnnotationDocument(input: ImportParserInput): AnnotationDocument {
  // 既存保存 payload の annotations と metadata を読み、旧 key 名も受け入れて document に戻す。
  const payload = assertRecord(input.payload);
  // 旧 payload には relations が残ることがあるが、現在の保存形式では graph edges を使うため互換読み込みでは無視する。
  if (Array.isArray(payload.relations) && payload.relations.length > 0) {
    console.warn("saved_payload relations are ignored in the initial rectangle annotation scope");
  }
  const annotations = assertRecord(payload.annotations ?? {});
  const metadata = assertRecord(payload.metadata ?? {});
  const boxes = readArray(annotations.boxes ?? payload.boxes).map((value: unknown) => parseBox(value));
  const groups = readArray(annotations.groups ?? payload.groups).map((value: unknown) => parseGraphGroup(value));
  const edges = readArray(annotations.edges ?? payload.edges).map((value: unknown) => parseGraphEdge(value));
  return {
    documentFolder: input.documentFolder,
    pageFileName: input.pageFileName,
    imageUrl: input.imageUrl,
    imageWidth: readNullableNumber(metadata.imageWidth ?? payload.imageWidth),
    imageHeight: readNullableNumber(metadata.imageHeight ?? payload.imageHeight),
    boxes: normalizeBoxesForSave(boxes),
    groups,
    edges
  };
}

function parseGraphGroup(value: unknown): AnnotationGraphGroup {
  // camelCase と snake_case の両方を受け入れ、欠落 id は互換読み込み用に生成する。
  const group = assertRecord(value);
  return {
    groupId: readString(group.groupId ?? group.group_id, crypto.randomUUID()),
    groupTypeIds: readGraphTypeIds(group.groupTypeIds ?? group.group_type_ids, group.groupTypeId ?? group.group_type_id),
    members: readArray(group.members).map((memberValue: unknown, memberIndex: number) => parseGraphGroupMember(memberValue, memberIndex))
  };
}

function parseGraphGroupMember(value: unknown, memberIndex: number): AnnotationGraphGroupMember {
  // member type に応じて box/group の参照先を読み、order がない旧 payload では配列順を使う。
  const member = assertRecord(value);
  const memberType = member.memberType ?? member.member_type;
  const memberId = readString(member.memberId ?? member.member_id, crypto.randomUUID());
  if (memberType === "group") {
    return { memberId, memberType: "group", memberGroupId: readString(member.memberGroupId ?? member.member_group_id, ""), memberOrder: readNullableNumber(member.memberOrder ?? member.member_order) ?? memberIndex };
  }
  return { memberId, memberType: "box", memberBoxId: readString(member.memberBoxId ?? member.member_box_id, ""), memberOrder: readNullableNumber(member.memberOrder ?? member.member_order) ?? memberIndex };
}

function parseGraphEdge(value: unknown): AnnotationGraphEdge {
  // edge の id、type、source/target を旧保存 payload から読み、欠落 id は生成する。
  const edge = assertRecord(value);
  return {
    edgeId: readString(edge.edgeId ?? edge.edge_id, crypto.randomUUID()),
    relationTypeIds: readGraphTypeIds(edge.relationTypeIds ?? edge.relation_type_ids, edge.relationTypeId ?? edge.relation_type_id),
    source: parseGraphNode(edge.source),
    target: parseGraphNode(edge.target)
  };
}

function readGraphTypeIds(value: unknown, legacyValue: unknown): string[] {
  const ids = Array.isArray(value) ? value.map((item: unknown): string => readString(item, "")) : [readString(legacyValue, "")];
  return [...new Set(ids.map((id: string): string => id.trim()).filter((id: string): boolean => id !== ""))];
}

function parseGraphNode(value: unknown): AnnotationGraphNode {
  // graph node は group だけを明示判定し、それ以外は旧 payload 互換で box node として扱う。
  const node = assertRecord(value);
  const nodeType = node.nodeType ?? node.node_type;
  if (nodeType === "group") return { nodeType: "group", groupId: readString(node.groupId ?? node.group_id, "") };
  return { nodeType: "box", boxId: readString(node.boxId ?? node.box_id, "") };
}
