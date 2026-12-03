import { projectSamePageRelations } from "$lib/annotation/relation-conversion";
import { APP_SCHEMA_VERSION } from "$lib/server/db";
import type { AnnotationExportTask } from "$lib/server/repositories/tasks";
import type { AnnotationPageState, AnnotationRelation, AnnotationTaskPage } from "$lib/types/domain";

export type TaskAnnotationExportPayload = {
  formatVersion: 1;
  taskId: string;
  document: Pick<AnnotationExportTask["document"], "id" | "folderName" | "title">;
  stateVersion: number;
  pages: Array<{
    taskPageId: string;
    pageFileName: string;
    taskPageOrder: number;
    lastSavedAt: string | null;
    imageWidth: number | null;
    imageHeight: number | null;
    annotations: Pick<AnnotationPageState, "boxes" | "groups"> | null;
  }>;
  relations: AnnotationRelation[];
};

export function toTaskAnnotationExportPayload(exportTask: AnnotationExportTask): TaskAnnotationExportPayload {
  const { task, document, stateVersion, relations, pages } = exportTask;
  return {
    formatVersion: 1,
    taskId: task.id,
    document: { id: document.id, folderName: document.folderName, title: document.title },
    stateVersion,
    pages: pages.map(({ taskPage, state, imageWidth, imageHeight }) => ({
      taskPageId: taskPage.id,
      pageFileName: taskPage.fileName,
      taskPageOrder: taskPage.taskPageOrder,
      lastSavedAt: taskPage.lastSavedAt,
      imageWidth,
      imageHeight,
      annotations: taskPage.lastSavedAt === null ? null : { boxes: state.boxes, groups: state.groups },
    })),
    relations,
  };
}

export type SavedAnnotationExportPayload = {
  metadata: { savedAt: string; textbookFolder: string; page: string; imageWidth: number | null; imageHeight: number | null };
  annotations: { boxes: AnnotationPageState["boxes"]; groups: AnnotationPageState["groups"]; edges: ReturnType<typeof projectSamePageRelations> };
};

export function toSavedAnnotationExportPayload(input: {
  taskPage: AnnotationTaskPage;
  state: AnnotationPageState;
  relations: AnnotationRelation[];
  imageWidth: number | null;
  imageHeight: number | null;
}): SavedAnnotationExportPayload {
  return {
    metadata: { savedAt: input.taskPage.lastSavedAt ?? "", textbookFolder: input.taskPage.documentFolder, page: input.taskPage.fileName, imageWidth: input.imageWidth, imageHeight: input.imageHeight },
    annotations: { boxes: input.state.boxes, groups: input.state.groups, edges: projectSamePageRelations(input.taskPage.id, input.relations) }
  };
}

export function toTaskExportManifest(task: AnnotationExportTask, sourceSnapshotStartedAt: string): object {
  return {
    formatVersion: 2,
    sourceSnapshotStartedAt,
    sourceSchemaVersion: APP_SCHEMA_VERSION,
    stateVersion: task.stateVersion,
    task: task.task,
    document: task.document,
    assignee: task.assignee,
    reviewer: task.reviewer,
    relations: task.relations,
    pages: task.pages.map(({ taskPage }) => taskPage.lastSavedAt === null
      ? { taskPageId: taskPage.id, documentPageId: taskPage.documentPageId, pageFileName: taskPage.fileName, taskPageOrder: taskPage.taskPageOrder, lastSavedAt: null, exported: false, reason: "not_saved" }
      : { taskPageId: taskPage.id, documentPageId: taskPage.documentPageId, pageFileName: taskPage.fileName, taskPageOrder: taskPage.taskPageOrder, lastSavedAt: taskPage.lastSavedAt, exported: true, path: `${taskPage.documentFolder}/${pageJsonFileName(taskPage.fileName)}` })
  };
}

export function pageJsonFileName(pageFileName: string): string {
  const index = pageFileName.lastIndexOf(".");
  return `${index > 0 ? pageFileName.slice(0, index) : pageFileName}.json`;
}
