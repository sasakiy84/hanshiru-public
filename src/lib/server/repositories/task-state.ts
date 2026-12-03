import { error } from "@sveltejs/kit";
import type { ImageDimensions } from "../document-image-dimensions";
import type { Database } from "bun:sqlite";
import { normalizeBoxesForSave } from "$lib/annotation/geometry";
import { normalizeGraphForSave } from "$lib/annotation/graph";
import { buildGroupBounds } from "$lib/annotation/graph-operations";
import { getDatabase } from "$lib/server/db";
import { buildImageUrls } from "$lib/server/repositories/settings";
import type {
  AnnotationBox,
  AnnotationGraphGroup,
  AnnotationGraphGroupMember,
  AnnotationNodeRef,
  AnnotationPageState,
  AnnotationRelation,
  AnnotationRemoteNodeSummary,
  AnnotationSaveRequest,
  AnnotationSaveResponse,
  AnnotationTaskEditorState,
  AnnotationTaskPage,
  CurrentUser,
  WorkflowStatus
} from "$lib/types/domain";

type TaskAccessRow = { id: string; assignee_user_id: string; workflow_status: WorkflowStatus; annotation_state_version: number };
type PageAccessRow = { id: string; task_id: string; document_page_id: string; file_name: string; task_page_order: number; last_saved_at: string | null; document_folder: string; width: number | null; height: number | null };
type NodeRow = { node_type: "box" | "group"; node_id: string; x1_normalized: number | null; y1_normalized: number | null; x2_normalized: number | null; y2_normalized: number | null; confidence: number | null; text: string | null; category_id: string | null };
type GroupRow = { node_id: string; group_type_ids: string | null; member_id: string | null; member_node_type: "box" | "group" | null; member_node_id: string | null; member_order: number | null };
type RelationRow = { relation_id: string; relation_type_ids: string | null; source_task_page_id: string; source_node_type: "box" | "group"; source_node_id: string; target_task_page_id: string; target_node_type: "box" | "group"; target_node_id: string };

export type CrossPageRelationVlmEndpointSnapshot = {
  taskPage: AnnotationTaskPage;
  page: AnnotationPageState;
  imageWidth: number | null;
  imageHeight: number | null;
};

export type CrossPageRelationVlmTarget = {
  stateVersion: number;
  relation: AnnotationRelation;
  source: CrossPageRelationVlmEndpointSnapshot;
  target: CrossPageRelationVlmEndpointSnapshot;
};

export class AnnotationStateConflictError extends Error {
  readonly currentStateVersion: number;

  constructor(currentStateVersion: number) {
    super("Annotation state conflict.");
    this.name = "AnnotationStateConflictError";
    this.currentStateVersion = currentStateVersion;
  }
}

export function retrieveTaskEditorState(taskId: string, taskPageId: string, user: CurrentUser, db: Database = getDatabase()): AnnotationTaskEditorState {
  db.run("BEGIN");
  try {
    const task = assertTaskAccess(taskId, user, db);
    assertTaskPage(taskId, taskPageId, db);
    const page = retrieveCurrentTaskPageState(taskPageId, db);
    const relations = retrieveIncidentRelations(taskId, taskPageId, db);
    const result = {
      stateVersion: task.annotation_state_version,
      scopeFingerprint: fingerprintScope(page, relations),
      page,
      relations,
      remoteNodeSummaries: retrieveRemoteNodeSummaries(taskId, taskPageId, relations, db)
    };
    db.run("COMMIT");
    return result;
  } catch (caught) {
    if (db.inTransaction) db.run("ROLLBACK");
    throw caught;
  }
}

export function retrieveTargetTaskPageState(taskId: string, taskPageId: string, user: CurrentUser, db: Database = getDatabase()): {
  stateVersion: number;
  taskPage: AnnotationTaskPage;
  page: AnnotationPageState;
  imageWidth: number | null;
  imageHeight: number | null;
} {
  db.run("BEGIN");
  try {
    const task = assertTaskAccess(taskId, user, db);
    const row = assertTaskPage(taskId, taskPageId, db);
    const result = {
      stateVersion: task.annotation_state_version,
      taskPage: toTaskPage(row),
      page: retrieveCurrentTaskPageState(taskPageId, db),
      imageWidth: row.width,
      imageHeight: row.height
    };
    db.run("COMMIT");
    return result;
  } catch (caught) {
    if (db.inTransaction) db.run("ROLLBACK");
    throw caught;
  }
}

export function retrieveCurrentTaskPageState(taskPageId: string, db: Database = getDatabase()): AnnotationPageState {
  return {
    taskPageId,
    boxes: retrieveCurrentBoxes(taskPageId, db),
    groups: retrieveCurrentGroups(taskPageId, db)
  };
}

export function retrieveTaskRelations(taskId: string, db: Database = getDatabase()): AnnotationRelation[] {
  return retrieveRelationsWhere(taskId, "", [], db);
}

export function retrieveCrossPageRelationVlmTarget(
  taskId: string,
  currentTaskPageId: string,
  relationId: string,
  expectedStateVersion: number,
  user: CurrentUser,
  db: Database = getDatabase(),
): CrossPageRelationVlmTarget {
  db.run("BEGIN");
  try {
    const task = assertTaskAccess(taskId, user, db);
    if (
      task.workflow_status !== "pending" &&
      task.workflow_status !== "in_progress"
    ) {
      throw error(403, { message: "Task is not editable." });
    }
    if (task.annotation_state_version !== expectedStateVersion) {
      throw new AnnotationStateConflictError(task.annotation_state_version);
    }
    assertTaskPage(taskId, currentTaskPageId, db);
    const relation = retrieveRelationsWhere(
      taskId,
      "AND relations.relation_id = ?",
      [relationId],
      db,
    )[0];
    if (relation === undefined) {
      throw error(404, { message: "Relation was not found." });
    }
    if (
      relation.source.taskPageId === relation.target.taskPageId ||
      (relation.source.taskPageId !== currentTaskPageId &&
        relation.target.taskPageId !== currentTaskPageId)
    ) {
      throw error(400, {
        message: "Relation is not a cross-page relation in this page scope.",
      });
    }

    const source = retrieveVlmEndpointSnapshot(
      taskId,
      relation.source,
      db,
    );
    const target = retrieveVlmEndpointSnapshot(
      taskId,
      relation.target,
      db,
    );
    const result = {
      stateVersion: task.annotation_state_version,
      relation,
      source,
      target,
    };
    db.run("COMMIT");
    return result;
  } catch (caught) {
    if (db.inTransaction) db.run("ROLLBACK");
    throw caught;
  }
}

export function saveTaskPageState(taskId: string, taskPageId: string, user: CurrentUser, request: AnnotationSaveRequest, db: Database = getDatabase(), imageDimensions?: ImageDimensions): AnnotationSaveResponse {
  db.run("BEGIN IMMEDIATE");
  try {
    const task = assertTaskAccess(taskId, user, db);
    if (task.workflow_status !== "pending" && task.workflow_status !== "in_progress") throw error(403, { message: "Task is not editable." });
    const taskPage = assertTaskPage(taskId, taskPageId, db);
    if (imageDimensions !== undefined) {
      if (!Number.isSafeInteger(imageDimensions.width) || imageDimensions.width <= 0 || !Number.isSafeInteger(imageDimensions.height) || imageDimensions.height <= 0) throw error(400, { message: "Invalid image dimensions." });
      db.query("UPDATE document_pages SET width = ?, height = ? WHERE id = ?").run(imageDimensions.width, imageDimensions.height, taskPage.document_page_id);
    }
    assertRelationsIncident(request.relations, taskPageId);

    const currentPage = retrieveCurrentTaskPageState(taskPageId, db);
    const currentRelations = retrieveIncidentRelations(taskId, taskPageId, db);
    const currentFingerprint = fingerprintScope(currentPage, currentRelations);
    const candidateFingerprint = fingerprintScope({ taskPageId, boxes: request.boxes, groups: request.groups }, request.relations);
    if (taskPage.last_saved_at !== null && candidateFingerprint === currentFingerprint) {
      db.run("COMMIT");
      return { unchanged: true, stateVersion: task.annotation_state_version, scopeFingerprint: currentFingerprint, savedAt: taskPage.last_saved_at };
    }
    if (request.baseStateVersion !== task.annotation_state_version && request.baseScopeFingerprint !== currentFingerprint) {
      throw new AnnotationStateConflictError(task.annotation_state_version);
    }

    const boxes = normalizeBoxesForSave(request.boxes);
    assertUniqueBoxIds(boxes);
    assertKnownBoxCategories(boxes, db);
    const graph = normalizeGraphForSave({
      boxes,
      groups: request.groups,
      edges: [],
      relationTypeIds: retrieveIds("annotation_relation_types", db),
      groupTypeIds: retrieveIds("annotation_group_types", db)
    });
    assertUniqueGroupMemberIds(graph.groups);
    const relations = normalizeAndValidateRelations(taskId, taskPageId, boxes, graph.groups, request.relations, db);

    deleteIncidentRelations(taskId, taskPageId, db);
    // 矩形を再登録する保存方式でも、同じIDの検討情報は最新の内容を保持する。
    const considerations = db.query<{ node_id: string; consideration_memo: string; consideration_created_by_user_id: string; consideration_created_at: string }, [string]>(
      "SELECT node_id, consideration_memo, consideration_created_by_user_id, consideration_created_at FROM annotation_nodes WHERE annotation_task_page_id = ? AND node_type = 'box' AND consideration_memo IS NOT NULL",
    ).all(taskPageId);
    db.query("DELETE FROM annotation_nodes WHERE annotation_task_page_id = ?").run(taskPageId);
    insertCurrentPage(taskPageId, boxes, graph.groups, db);
    const restoreConsideration = db.query("UPDATE annotation_nodes SET consideration_memo = ?, consideration_created_by_user_id = ?, consideration_created_at = ? WHERE annotation_task_page_id = ? AND node_type = 'box' AND node_id = ?");
    for (const record of considerations) restoreConsideration.run(record.consideration_memo, record.consideration_created_by_user_id, record.consideration_created_at, taskPageId, record.node_id);
    insertRelations(taskId, relations, db);

    const now = new Date().toISOString();
    db.query("UPDATE annotation_task_pages SET last_saved_at = ? WHERE id = ? AND task_id = ?").run(now, taskPageId, taskId);
    db.query(`UPDATE annotation_tasks
      SET annotation_state_version = annotation_state_version + 1,
          workflow_status = CASE WHEN workflow_status = 'pending' THEN 'in_progress' ELSE workflow_status END,
          last_saved_at = ?, updated_at = ?
      WHERE id = ?`).run(now, now, taskId);
    const stateVersion = task.annotation_state_version + 1;
    const scopeFingerprint = fingerprintScope({ taskPageId, boxes, groups: graph.groups }, relations);
    db.run("COMMIT");
    return { unchanged: false, stateVersion, scopeFingerprint, savedAt: now };
  } catch (caught) {
    if (db.inTransaction) db.run("ROLLBACK");
    throw caught;
  }
}

export function fingerprintScope(page: AnnotationPageState, relations: AnnotationRelation[]): string {
  const canonical = {
    boxes: normalizeBoxesForSave(page.boxes),
    groups: page.groups.map((group, groupIndex) => ({
      groupId: group.groupId,
      groupTypeIds: normalizeTypeIdsForFingerprint(group.groupTypeIds),
      members: group.members.map((member, memberIndex): AnnotationGraphGroupMember => member.memberType === "box"
        ? { memberId: member.memberId || `g${groupIndex}-m${memberIndex}`, memberType: "box", memberBoxId: member.memberBoxId, memberOrder: memberIndex }
        : { memberId: member.memberId || `g${groupIndex}-m${memberIndex}`, memberType: "group", memberGroupId: member.memberGroupId, memberOrder: memberIndex })
    })).sort((left, right) => left.groupId.localeCompare(right.groupId)),
    relations: relations.map((relation) => ({
      relationId: relation.relationId,
      relationTypeIds: normalizeTypeIdsForFingerprint(relation.relationTypeIds),
      source: {
        taskPageId: relation.source.taskPageId,
        nodeType: relation.source.nodeType,
        nodeId: relation.source.nodeId
      },
      target: {
        taskPageId: relation.target.taskPageId,
        nodeType: relation.target.nodeType,
        nodeId: relation.target.nodeId
      }
    })).sort((left, right) => left.relationId.localeCompare(right.relationId))
  };
  const hash = new Bun.CryptoHasher("sha256");
  hash.update(JSON.stringify(canonical));
  return hash.digest("hex");
}

function normalizeTypeIdsForFingerprint(typeIds: string[]): string[] {
  return [...new Set(typeIds.map((id) => id.trim()).filter(Boolean))].sort();
}

function assertUniqueBoxIds(boxes: AnnotationBox[]): void {
  const boxIds = new Set<string>();
  for (const box of boxes) {
    if (box.boxId.trim() === "" || boxIds.has(box.boxId)) throw error(400, { message: "Box id must be unique and non-empty." });
    boxIds.add(box.boxId);
  }
}

function assertUniqueGroupMemberIds(groups: AnnotationGraphGroup[]): void {
  const memberIds = new Set<string>();
  for (const group of groups) {
    for (const member of group.members) {
      if (memberIds.has(member.memberId)) throw error(400, { message: "Group member id must be unique within the task page." });
      memberIds.add(member.memberId);
    }
  }
}

function normalizeAndValidateRelations(taskId: string, taskPageId: string, boxes: AnnotationBox[], groups: AnnotationGraphGroup[], relations: AnnotationRelation[], db: Database): AnnotationRelation[] {
  const relationIds = new Set<string>();
  const relationKeys = new Set<string>();
  const knownTypes = new Set(retrieveIds("annotation_relation_types", db));
  const localNodes = new Set([
    ...boxes.map((box) => `box:${box.boxId}`),
    ...groups.map((group) => `group:${group.groupId}`)
  ]);
  return relations.map((relation) => {
    if (relation.relationId.trim() === "" || relationIds.has(relation.relationId)) throw error(400, { message: "Relation id must be unique and non-empty." });
    const relationTypeIds = [...new Set(relation.relationTypeIds.map((id) => id.trim()).filter(Boolean))];
    if (relationTypeIds.some((id) => !knownTypes.has(id))) throw error(400, { message: "Relation type was not found." });
    assertEndpoint(taskId, taskPageId, relation.source, localNodes, db);
    assertEndpoint(taskId, taskPageId, relation.target, localNodes, db);
    if (nodeRefKey(relation.source) === nodeRefKey(relation.target)) throw error(400, { message: "Relation endpoints must be different." });
    const key = `${nodeRefKey(relation.source)}>${nodeRefKey(relation.target)}>${[...relationTypeIds].sort().join("|")}`;
    if (relationKeys.has(key)) throw error(400, { message: "Duplicate relation." });
    const existing = db.query<{ source_task_page_id: string; target_task_page_id: string }, [string, string]>("SELECT source_task_page_id, target_task_page_id FROM annotation_relations WHERE task_id = ? AND relation_id = ?").get(taskId, relation.relationId);
    if (existing !== null && existing.source_task_page_id !== taskPageId && existing.target_task_page_id !== taskPageId) throw error(400, { message: "Relation id is already used outside this page scope." });
    relationIds.add(relation.relationId);
    relationKeys.add(key);
    return { ...relation, relationTypeIds };
  });
}

function assertEndpoint(taskId: string, currentPageId: string, endpoint: AnnotationNodeRef, localNodes: Set<string>, db: Database): void {
  if (endpoint.taskPageId === currentPageId) {
    if (!localNodes.has(`${endpoint.nodeType}:${endpoint.nodeId}`)) throw error(400, { message: "Relation endpoint was not found in the candidate page state." });
    return;
  }
  const row = db.query<{ node_id: string }, [string, string, string, string]>(`
    SELECT annotation_nodes.node_id
    FROM annotation_nodes
    JOIN annotation_task_pages ON annotation_task_pages.id = annotation_nodes.annotation_task_page_id
    WHERE annotation_task_pages.task_id = ? AND annotation_nodes.annotation_task_page_id = ?
      AND annotation_nodes.node_type = ? AND annotation_nodes.node_id = ?
  `).get(taskId, endpoint.taskPageId, endpoint.nodeType, endpoint.nodeId);
  if (row === null) throw error(400, { message: "Remote relation endpoint was not found in this task." });
}

function assertRelationsIncident(relations: AnnotationRelation[], taskPageId: string): void {
  if (relations.some((relation) => relation.source.taskPageId !== taskPageId && relation.target.taskPageId !== taskPageId)) {
    throw error(400, { message: "Every relation must be incident to the current task page." });
  }
}

export class UnknownAnnotationCategoriesError extends Error {
  constructor() { super("Category was not found."); }
}

function assertKnownBoxCategories(boxes: AnnotationBox[], db: Database): void {
  const known = new Set(retrieveIds("annotation_categories", db));
  if (boxes.some((box) => box.categoryIds.some((id) => !known.has(id)))) throw new UnknownAnnotationCategoriesError();
}

function insertCurrentPage(taskPageId: string, boxes: AnnotationBox[], groups: AnnotationGraphGroup[], db: Database): void {
  const insertNode = db.query(`INSERT INTO annotation_nodes
    (annotation_task_page_id, node_type, node_id, node_order, x1_normalized, y1_normalized, x2_normalized, y2_normalized, confidence, text)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const insertCategory = db.query("INSERT INTO annotation_box_categories (annotation_task_page_id, node_id, category_id, member_order) VALUES (?, ?, ?, ?)");
  boxes.forEach((box, index) => {
    insertNode.run(taskPageId, "box", box.boxId, index, ...box.xyxyNormalized, box.confidence, box.text);
    box.categoryIds.forEach((categoryId, memberOrder) => insertCategory.run(taskPageId, box.boxId, categoryId, memberOrder));
  });
  groups.forEach((group, index) => insertNode.run(taskPageId, "group", group.groupId, index, null, null, null, null, null, null));
  const insertType = db.query("INSERT INTO annotation_graph_group_type_members (annotation_task_page_id, node_id, group_type_id, member_order) VALUES (?, ?, ?, ?)");
  const insertMember = db.query("INSERT INTO annotation_graph_group_members (annotation_task_page_id, group_node_id, member_id, member_node_type, member_node_id, member_order) VALUES (?, ?, ?, ?, ?, ?)");
  groups.forEach((group) => {
    group.groupTypeIds.forEach((typeId, order) => insertType.run(taskPageId, group.groupId, typeId, order));
    group.members.forEach((member) => insertMember.run(taskPageId, group.groupId, member.memberId, member.memberType, member.memberType === "box" ? member.memberBoxId : member.memberGroupId, member.memberOrder));
  });
}

function insertRelations(taskId: string, relations: AnnotationRelation[], db: Database): void {
  const insertRelation = db.query(`INSERT INTO annotation_relations
    (task_id, relation_id, source_task_page_id, source_node_type, source_node_id, target_task_page_id, target_node_type, target_node_id, relation_type_key, relation_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const insertType = db.query("INSERT INTO annotation_relation_type_members (task_id, relation_id, relation_type_id, member_order) VALUES (?, ?, ?, ?)");
  relations.forEach((relation, index) => {
    insertRelation.run(taskId, relation.relationId, relation.source.taskPageId, relation.source.nodeType, relation.source.nodeId, relation.target.taskPageId, relation.target.nodeType, relation.target.nodeId, [...relation.relationTypeIds].sort().join("|"), index);
    relation.relationTypeIds.forEach((typeId, order) => insertType.run(taskId, relation.relationId, typeId, order));
  });
}

function deleteIncidentRelations(taskId: string, taskPageId: string, db: Database): void {
  db.query("DELETE FROM annotation_relations WHERE task_id = ? AND (source_task_page_id = ? OR target_task_page_id = ?)").run(taskId, taskPageId, taskPageId);
}

function retrieveCurrentBoxes(taskPageId: string, db: Database): AnnotationBox[] {
  const rows = db.query<NodeRow, [string]>(`SELECT annotation_nodes.*, annotation_box_categories.category_id
    FROM annotation_nodes LEFT JOIN annotation_box_categories
      ON annotation_box_categories.annotation_task_page_id = annotation_nodes.annotation_task_page_id
     AND annotation_box_categories.node_id = annotation_nodes.node_id
    WHERE annotation_nodes.annotation_task_page_id = ? AND annotation_nodes.node_type = 'box'
    ORDER BY annotation_nodes.node_order, annotation_box_categories.member_order`).all(taskPageId);
  const boxes = new Map<string, AnnotationBox>();
  for (const row of rows) {
    if (row.x1_normalized === null || row.y1_normalized === null || row.x2_normalized === null || row.y2_normalized === null || row.confidence === null) continue;
    const box = boxes.get(row.node_id) ?? { boxId: row.node_id, xyxyNormalized: [row.x1_normalized, row.y1_normalized, row.x2_normalized, row.y2_normalized], categoryIds: [], confidence: row.confidence, text: row.text };
    if (row.category_id !== null) box.categoryIds.push(row.category_id);
    boxes.set(row.node_id, box);
  }
  return [...boxes.values()];
}

function retrieveCurrentGroups(taskPageId: string, db: Database): AnnotationGraphGroup[] {
  const rows = db.query<GroupRow, [string]>(`SELECT nodes.node_id,
      (SELECT GROUP_CONCAT(group_type_id, '|') FROM (SELECT group_type_id FROM annotation_graph_group_type_members WHERE annotation_task_page_id = nodes.annotation_task_page_id AND node_id = nodes.node_id ORDER BY member_order)) AS group_type_ids,
      members.member_id, members.member_node_type, members.member_node_id, members.member_order
    FROM annotation_nodes AS nodes
    LEFT JOIN annotation_graph_group_members AS members
      ON members.annotation_task_page_id = nodes.annotation_task_page_id AND members.group_node_id = nodes.node_id
    WHERE nodes.annotation_task_page_id = ? AND nodes.node_type = 'group'
    ORDER BY nodes.node_order, members.member_order`).all(taskPageId);
  const groups = new Map<string, AnnotationGraphGroup>();
  for (const row of rows) {
    const group = groups.get(row.node_id) ?? { groupId: row.node_id, groupTypeIds: readIds(row.group_type_ids), members: [] as AnnotationGraphGroupMember[] };
    if (row.member_id !== null && row.member_node_type !== null && row.member_node_id !== null && row.member_order !== null) {
      group.members.push(row.member_node_type === "box"
        ? { memberId: row.member_id, memberType: "box", memberBoxId: row.member_node_id, memberOrder: row.member_order }
        : { memberId: row.member_id, memberType: "group", memberGroupId: row.member_node_id, memberOrder: row.member_order });
    }
    groups.set(row.node_id, group);
  }
  return [...groups.values()];
}

function retrieveIncidentRelations(taskId: string, taskPageId: string, db: Database): AnnotationRelation[] {
  return retrieveRelationsWhere(taskId, "AND (relations.source_task_page_id = ? OR relations.target_task_page_id = ?)", [taskPageId, taskPageId], db);
}

function retrieveRelationsWhere(taskId: string, extraWhere: string, params: string[], db: Database): AnnotationRelation[] {
  return db.query<RelationRow, string[]>(`SELECT relations.*,
      (SELECT GROUP_CONCAT(relation_type_id, '|') FROM (SELECT relation_type_id FROM annotation_relation_type_members WHERE task_id = relations.task_id AND relation_id = relations.relation_id ORDER BY member_order)) AS relation_type_ids
    FROM annotation_relations AS relations WHERE relations.task_id = ? ${extraWhere}
    ORDER BY relations.relation_order, relations.relation_id`).all(taskId, ...params).map((row) => ({
      relationId: row.relation_id,
      relationTypeIds: readIds(row.relation_type_ids),
      source: { taskPageId: row.source_task_page_id, nodeType: row.source_node_type, nodeId: row.source_node_id },
      target: { taskPageId: row.target_task_page_id, nodeType: row.target_node_type, nodeId: row.target_node_id }
    }));
}

function retrieveRemoteNodeSummaries(taskId: string, currentPageId: string, relations: AnnotationRelation[], db: Database): AnnotationRemoteNodeSummary[] {
  const refs = relations.flatMap((relation) => [relation.source, relation.target]).filter((node) => node.taskPageId !== currentPageId);
  const unique = new Map(refs.map((node) => [nodeRefKey(node), node]));
  const pageIds = [...new Set([...unique.values()].map((node) => node.taskPageId))];
  const pageRows = pageIds.map((pageId) => assertTaskPage(taskId, pageId, db));
  const imageUrls = buildImageUrls(
    pageRows.map((row) => ({ documentFolder: row.document_folder, pageFileName: row.file_name })),
    db,
  );
  const pages = new Map(pageRows.map((row, index) => {
    const state = retrieveCurrentTaskPageState(row.id, db);
    return [row.id, {
      row,
      imageUrl: imageUrls[index],
      state,
      groupBounds: buildGroupBounds(state.boxes, state.groups, { width: 1, height: 1 }, 0)
    }];
  }));

  return [...unique.values()].map((node) => {
    const page = pages.get(node.taskPageId);
    if (page === undefined) throw new Error(`Missing remote page ${node.taskPageId}.`);
    const box = node.nodeType === "box" ? page.state.boxes.find((item) => item.boxId === node.nodeId) : undefined;
    const groupBounds = node.nodeType === "group" ? page.groupBounds.get(node.nodeId) : undefined;
    const xyxyNormalized = box?.xyxyNormalized ?? (groupBounds === undefined ? null : [
      groupBounds.x,
      groupBounds.y,
      groupBounds.x + groupBounds.width,
      groupBounds.y + groupBounds.height
    ] satisfies AnnotationBox["xyxyNormalized"]);
    const text = box?.text ?? null;
    const label = text?.trim() || node.nodeId;
    return {
      node,
      taskPageOrder: page.row.task_page_order,
      pageFileName: page.row.file_name,
      label: label.slice(0, 80),
      text,
      preview: xyxyNormalized === null ? null : {
        imageUrl: page.imageUrl,
        imageWidth: page.row.width,
        imageHeight: page.row.height,
        xyxyNormalized
      }
    };
  });
}

function retrieveVlmEndpointSnapshot(
  taskId: string,
  endpoint: AnnotationNodeRef,
  db: Database,
): CrossPageRelationVlmEndpointSnapshot {
  const row = assertTaskPage(taskId, endpoint.taskPageId, db);
  const page = retrieveCurrentTaskPageState(endpoint.taskPageId, db);
  const nodeExists = endpoint.nodeType === "box"
    ? page.boxes.some((box) => box.boxId === endpoint.nodeId)
    : page.groups.some((group) => group.groupId === endpoint.nodeId);
  if (!nodeExists) {
    throw error(400, { message: "Relation endpoint was not found." });
  }
  return {
    taskPage: toTaskPage(row),
    page,
    imageWidth: row.width,
    imageHeight: row.height,
  };
}

function assertTaskAccess(taskId: string, user: CurrentUser, db: Database): TaskAccessRow {
  const task = db.query<TaskAccessRow, [string]>("SELECT id, assignee_user_id, workflow_status, annotation_state_version FROM annotation_tasks WHERE id = ?").get(taskId);
  if (task === null) throw error(404, { message: "Task was not found." });
  if (user.role !== "admin" && task.assignee_user_id !== user.id) throw error(403, { message: "Task access denied." });
  return task;
}

function assertTaskPage(taskId: string, taskPageId: string, db: Database): PageAccessRow {
  const row = db.query<PageAccessRow, [string, string]>(`SELECT pages.*, document_pages.file_name, document_pages.width, document_pages.height, documents.folder_name AS document_folder
    FROM annotation_task_pages AS pages
    JOIN document_pages ON document_pages.id = pages.document_page_id
    JOIN documents ON documents.id = document_pages.document_id
    WHERE pages.task_id = ? AND pages.id = ?`).get(taskId, taskPageId);
  if (row === null) throw error(404, { message: "Task page was not found." });
  return row;
}

function retrieveIds(table: "annotation_categories" | "annotation_relation_types" | "annotation_group_types", db: Database): string[] {
  return db.query<{ id: string }, []>(`SELECT id FROM ${table} ORDER BY sort_order, id`).all().map((row) => row.id);
}

function readIds(value: string | null): string[] {
  return value === null || value === "" ? [] : value.split("|");
}

function nodeRefKey(node: AnnotationNodeRef): string {
  return `${node.taskPageId}:${node.nodeType}:${node.nodeId}`;
}

function toTaskPage(row: PageAccessRow): AnnotationTaskPage {
  return { id: row.id, documentFolder: row.document_folder, taskId: row.task_id, documentPageId: row.document_page_id, fileName: row.file_name, taskPageOrder: row.task_page_order, lastSavedAt: row.last_saved_at };
}
