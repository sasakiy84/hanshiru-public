// E2Eで保存結果を確認するための状態取得と比較。
import { authenticationUserTestData } from "../fixtures/authentication";
import type { AnnotationBox, AnnotationGraphEdge, AnnotationGraphGroup, AnnotationRelation } from "../../src/lib/types/domain";
import { getDatabase } from "../../src/lib/server/db";
import { projectSamePageRelations } from "../../src/lib/annotation/relation-conversion";
import { listTaskPages } from "../../src/lib/server/repositories/tasks";
import { retrieveTaskEditorState } from "../../src/lib/server/repositories/task-state";

export function canonicalBoxes(boxes: AnnotationBox[]): AnnotationBox[] {
  return boxes
    .map((box) => ({
      ...box,
      categoryIds: [...box.categoryIds].sort(),
    }))
    .sort((left, right) => left.boxId.localeCompare(right.boxId));
}

export function readTaskPageSaveState(taskId: string): Array<{
  taskPageId: string;
  fileName: string;
  saved: boolean;
}> {
  const db = getDatabase();
  return listTaskPages(taskId, authenticationUserTestData, db).map((page) => ({
    taskPageId: page.id,
    fileName: page.fileName,
    saved: page.lastSavedAt !== null,
  }));
}

export function readCurrentPageDocument(
  taskId: string,
  taskPageId: string,
): {
  stateVersion: number;
  boxes: AnnotationBox[];
  groups: AnnotationGraphGroup[];
  edges: AnnotationGraphEdge[];
  relations: AnnotationRelation[];
} {
  const state = retrieveTaskEditorState(
    taskId,
    taskPageId,
    authenticationUserTestData,
    getDatabase(),
  );
  return {
    stateVersion: state.stateVersion,
    boxes: canonicalBoxes(state.page.boxes),
    groups: state.page.groups,
    edges: projectSamePageRelations(taskPageId, state.relations),
    relations: state.relations,
  };
}
