// アノテーションの関連付けとグループ操作で使う副作用のない判定と座標計算をまとめる。
import type {
  AnnotationBox,
  AnnotationGraphEdge,
  AnnotationGraphGroup,
  AnnotationGraphGroupMember,
  AnnotationGraphNode,
} from "$lib/types/domain";

export type GraphRect = { x: number; y: number; width: number; height: number };
export type GraphImageSize = { width: number; height: number };

// group の入れ子が深すぎると画面上の枠線と member 候補の理解が難しくなるため、UI と保存検証で同じ上限を使う。
export const maximumGroupNestingDepth = 4;

export function nodeKey(node: AnnotationGraphNode): string {
  return node.nodeType === "box"
    ? `box:${node.boxId}`
    : `group:${node.groupId}`;
}

export function nodeReferencesBox(
  node: AnnotationGraphNode,
  boxIds: ReadonlySet<string>,
): boolean {
  return node.nodeType === "box" && boxIds.has(node.boxId);
}

export function nodeReferencesGroup(
  node: AnnotationGraphNode,
  groupId: string,
): boolean {
  return node.nodeType === "group" && node.groupId === groupId;
}

export function canAddGroupMember(
  groups: AnnotationGraphGroup[],
  targetGroupId: string,
  memberGroupId: string,
): boolean {
  // 追加後の仮 group 構造を作り、循環や深さ超過が起きない候補だけを許可する。
  if (targetGroupId === memberGroupId) return false;
  const nextGroups = groups.map(
    (group: AnnotationGraphGroup): AnnotationGraphGroup => {
      if (group.groupId !== targetGroupId) return group;
      return {
        ...group,
        members: [
          ...group.members,
          {
            memberId: "candidate",
            memberType: "group",
            memberGroupId,
            memberOrder: group.members.length,
          },
        ],
      };
    },
  );
  return !hasGroupCycleOrDepthOverflow(nextGroups);
}

export function canCreateGroupWithMembers(
  groups: AnnotationGraphGroup[],
  memberGroupIds: string[],
): boolean {
  // 新しいwrapper groupを追加した時点で深さ上限を超えないgroup候補だけを許可する。
  const existingGroupIds = new Set(groups.map((group) => group.groupId));
  const uniqueMemberGroupIds = [...new Set(memberGroupIds)].filter((groupId) =>
    existingGroupIds.has(groupId),
  );
  let candidateGroupId = "candidate-group";
  while (existingGroupIds.has(candidateGroupId)) {
    candidateGroupId = `${candidateGroupId}-next`;
  }
  const candidateGroup: AnnotationGraphGroup = {
    groupId: candidateGroupId,
    groupTypeIds: [],
    members: uniqueMemberGroupIds.map((memberGroupId, memberOrder) => ({
      memberId: `candidate-member-${memberOrder}`,
      memberType: "group",
      memberGroupId,
      memberOrder,
    })),
  };
  return !hasGroupCycleOrDepthOverflow([...groups, candidateGroup]);
}

export function hasGroupCycleOrDepthOverflow(
  groups: AnnotationGraphGroup[],
  maximumDepth: number = maximumGroupNestingDepth,
): boolean {
  // group graph 全体をたどり、保存や UI 操作で扱えない循環と深すぎる入れ子を検出する。
  const groupsById = new Map(
    groups.map((group: AnnotationGraphGroup) => [group.groupId, group]),
  );
  for (const group of groups) {
    if (visitGroupForCycle(group.groupId, groupsById, [], 1, maximumDepth))
      return true;
  }
  return false;
}

export function retrieveGroupMemberBoxIds(
  groups: AnnotationGraphGroup[],
  group: AnnotationGraphGroup,
  visitedGroupIds: string[] = [],
): string[] {
  // 入れ子 group を再帰的に展開し、選択 group が最終的に含む box id を重複なしで返す。
  if (visitedGroupIds.includes(group.groupId)) return [];
  const nextVisitedGroupIds = [...visitedGroupIds, group.groupId];
  const boxIds: string[] = [];
  for (const member of group.members) {
    if (member.memberType === "box") {
      boxIds.push(member.memberBoxId);
      continue;
    }
    const nestedGroup = groups.find(
      (item: AnnotationGraphGroup) => item.groupId === member.memberGroupId,
    );
    if (nestedGroup !== undefined)
      boxIds.push(
        ...retrieveGroupMemberBoxIds(groups, nestedGroup, nextVisitedGroupIds),
      );
  }
  return boxIds.filter(
    (boxId: string, index: number) => boxIds.indexOf(boxId) === index,
  );
}

export type GraphMemberChange = {
  groupId: string;
  beforeMembers: AnnotationGraphGroupMember[];
  afterMembers: AnnotationGraphGroupMember[];
};

export type GraphReferenceCleanup = {
  groups: AnnotationGraphGroup[];
  edges: AnnotationGraphEdge[];
  deletedGroups: AnnotationGraphGroup[];
  deletedEdges: AnnotationGraphEdge[];
  memberChanges: GraphMemberChange[];
};

export function removeBoxesAndDanglingGraphReferences(input: {
  groups: AnnotationGraphGroup[];
  edges: AnnotationGraphEdge[];
  deletedBoxIds: ReadonlySet<string>;
}): GraphReferenceCleanup {
  // box を失って空になった group を再帰的に除き、親 group と edge の参照も最終状態まで整理する。
  let nextGroups = input.groups.map(
    (group): AnnotationGraphGroup => ({
      ...group,
      members: reindexMembers(
        group.members.filter(
          (member) =>
            member.memberType !== "box" ||
            !input.deletedBoxIds.has(member.memberBoxId),
        ),
      ),
    }),
  );
  const deletedGroupIds = new Set<string>();

  while (true) {
    const newlyEmptyGroupIds = new Set(
      nextGroups
        .filter((group) => group.members.length === 0)
        .map((group) => group.groupId),
    );
    if (newlyEmptyGroupIds.size === 0) break;
    for (const groupId of newlyEmptyGroupIds) deletedGroupIds.add(groupId);
    nextGroups = nextGroups
      .filter((group) => !newlyEmptyGroupIds.has(group.groupId))
      .map(
        (group): AnnotationGraphGroup => ({
          ...group,
          members: reindexMembers(
            group.members.filter(
              (member) =>
                member.memberType !== "group" ||
                !newlyEmptyGroupIds.has(member.memberGroupId),
            ),
          ),
        }),
      );
  }

  const edges = input.edges.filter(
    (edge) =>
      !nodeReferencesBox(edge.source, input.deletedBoxIds) &&
      !nodeReferencesBox(edge.target, input.deletedBoxIds) &&
      !nodeReferencesAnyGroup(edge.source, deletedGroupIds) &&
      !nodeReferencesAnyGroup(edge.target, deletedGroupIds),
  );
  const remainingEdgeIds = new Set(edges.map((edge) => edge.edgeId));
  const groupsById = new Map(nextGroups.map((group) => [group.groupId, group]));

  return {
    groups: nextGroups,
    edges,
    deletedGroups: input.groups.filter((group) =>
      deletedGroupIds.has(group.groupId),
    ),
    deletedEdges: input.edges.filter(
      (edge) => !remainingEdgeIds.has(edge.edgeId),
    ),
    memberChanges: input.groups.flatMap((beforeGroup): GraphMemberChange[] => {
      const afterGroup = groupsById.get(beforeGroup.groupId);
      if (
        afterGroup === undefined ||
        JSON.stringify(beforeGroup.members) ===
          JSON.stringify(afterGroup.members)
      ) {
        return [];
      }
      return [
        {
          groupId: beforeGroup.groupId,
          beforeMembers: beforeGroup.members,
          afterMembers: afterGroup.members,
        },
      ];
    }),
  };
}

// group は別の group を member にできるため、box だけでなく前 pass で求めた group bounds も使って外枠を広げる。
export function buildGroupBounds(
  boxes: AnnotationBox[],
  groups: AnnotationGraphGroup[],
  imageSize: GraphImageSize,
  padding: number = 8,
): Map<string, GraphRect> {
  // box と内側 group の外接矩形を複数 pass で集約し、入れ子 group の枠線位置を求める。
  const bounds = new Map<string, GraphRect>();
  for (let pass = 0; pass < maximumGroupNestingDepth; pass += 1) {
    for (const group of groups) {
      const rects = group.members
        .map((member) =>
          member.memberType === "box"
            ? boxBounds(boxes, member.memberBoxId, imageSize)
            : bounds.get(member.memberGroupId),
        )
        .filter((rect): rect is GraphRect => rect !== undefined);
      if (rects.length === 0) continue;
      const x1 = Math.min(...rects.map((rect: GraphRect) => rect.x));
      const y1 = Math.min(...rects.map((rect: GraphRect) => rect.y));
      const x2 = Math.max(
        ...rects.map((rect: GraphRect) => rect.x + rect.width),
      );
      const y2 = Math.max(
        ...rects.map((rect: GraphRect) => rect.y + rect.height),
      );
      bounds.set(group.groupId, {
        x: x1 - padding,
        y: y1 - padding,
        width: x2 - x1 + padding * 2,
        height: y2 - y1 + padding * 2,
      });
    }
  }
  return bounds;
}

export function boxBounds(
  boxes: AnnotationBox[],
  boxId: string,
  imageSize: GraphImageSize,
): GraphRect | undefined {
  // 正規化座標の box を、Konva や edge 描画で使う画像 pixel 座標の矩形に変換する。
  const box = boxes.find((item: AnnotationBox) => item.boxId === boxId);
  if (box === undefined) return undefined;
  const [x1, y1, x2, y2] = box.xyxyNormalized;
  return {
    x: x1 * imageSize.width,
    y: y1 * imageSize.height,
    width: (x2 - x1) * imageSize.width,
    height: (y2 - y1) * imageSize.height,
  };
}

export function nodeCenter(
  node: AnnotationGraphNode,
  boxes: AnnotationBox[],
  groupBounds: Map<string, GraphRect>,
  imageSize: GraphImageSize,
): { x: number; y: number } | null {
  const bounds =
    node.nodeType === "box"
      ? boxBounds(boxes, node.boxId, imageSize)
      : groupBounds.get(node.groupId);
  return bounds === undefined
    ? null
    : { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
}

function visitGroupForCycle(
  groupId: string,
  groupsById: Map<string, AnnotationGraphGroup>,
  visiting: string[],
  depth: number,
  maximumDepth: number,
): boolean {
  // DFS の訪問 stack と深さを使い、同じ group への再訪問または上限超過を検出する。
  if (depth > maximumDepth || visiting.includes(groupId)) return true;
  const group = groupsById.get(groupId);
  if (group === undefined) return false;
  const nextVisiting = [...visiting, groupId];
  return group.members.some(
    (member) =>
      member.memberType === "group" &&
      visitGroupForCycle(
        member.memberGroupId,
        groupsById,
        nextVisiting,
        depth + 1,
        maximumDepth,
      ),
  );
}

function reindexMembers(
  members: AnnotationGraphGroupMember[],
): AnnotationGraphGroupMember[] {
  return members.map((member, memberOrder) => ({ ...member, memberOrder }));
}

function nodeReferencesAnyGroup(
  node: AnnotationGraphNode,
  groupIds: ReadonlySet<string>,
): boolean {
  return node.nodeType === "group" && groupIds.has(node.groupId);
}
