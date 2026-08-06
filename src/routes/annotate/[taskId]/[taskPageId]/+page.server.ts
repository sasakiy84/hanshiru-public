import { requireLogin } from "$lib/server/auth";
import { projectSamePageRelations, promotePageEdges } from "$lib/annotation/relation-conversion";
import { buildImageUrl, buildImageUrls, listCategories, listCategoryAliases, listGroupTypeCompositeColors, listGroupTypes, listImportSources, listRelationTypeCompositeColors, listRelationTypes, listTaskPageTargetSummaries, listTasksForUser, retrieveGroupTypeColorDefaults, retrieveImportSnapshotForPage, retrieveRelationTypeColorDefaults, retrieveTaskEditorState, retrieveTaskPageForAccess } from "$lib/server/repositories";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals, params, url }) => {
  const user = requireLogin(locals.currentUser);
  const taskPage = retrieveTaskPageForAccess(params.taskId, params.taskPageId, user);
  const task = listTasksForUser(user).find((item) => item.id === params.taskId);
  const editorState = retrieveTaskEditorState(params.taskId, params.taskPageId, user);
  const targetPageRows = listTaskPageTargetSummaries(params.taskId, user);
  const taskPages = targetPageRows.map(({ taskPage: page }) => page);
  const targetPageImageUrls = buildImageUrls(
    targetPageRows.map(({ taskPage: page }) => ({
      documentFolder: page.documentFolder,
      pageFileName: page.fileName,
    })),
  );
  const targetPageSummaries = targetPageRows.map((summary, index) => ({
    taskPage: {
      id: summary.taskPage.id,
      fileName: summary.taskPage.fileName,
      taskPageOrder: summary.taskPage.taskPageOrder,
    },
    imageUrl: targetPageImageUrls[index],
    imageWidth: summary.imageWidth,
    imageHeight: summary.imageHeight,
    boxCount: summary.boxCount,
  }));
  const taskPageIndex = taskPages.findIndex((page) => page.id === taskPage.id);
  const importSourceId = url.searchParams.get("importSourceId");
  const shouldLoadImport = url.searchParams.get("loadImport") === "1" || taskPage.lastSavedAt === null;
  const previewImport = url.searchParams.get("previewImport") === "1";
  let importLoadMessage: string | null = null;
  let initiallyDirty = false;
  let importRelationImpact: { count: number; pageFileNames: string[] } = { count: 0, pageFileNames: [] };
  let relations = editorState.relations;
  let documentState = {
    documentFolder: taskPage.documentFolder,
    pageFileName: taskPage.fileName,
    imageUrl: buildImageUrl(taskPage.documentFolder, taskPage.fileName),
    imageWidth: null as number | null,
    imageHeight: null as number | null,
    boxes: editorState.page.boxes,
    groups: editorState.page.groups,
    edges: projectSamePageRelations(taskPage.id, editorState.relations)
  };

  if (shouldLoadImport && importSourceId !== null && importSourceId !== "") {
    const snapshot = retrieveImportSnapshotForPage(importSourceId, taskPage.documentPageId);
    if (snapshot === null) {
      importLoadMessage = locals.messages.importSnapshotMissing;
    } else {
      documentState = snapshot.document;
      const importedNodeKeys = new Set([
        ...snapshot.document.boxes.map((box) => `box:${box.boxId}`),
        ...snapshot.document.groups.map((group) => `group:${group.groupId}`)
      ]);
      const savedCrossPageRelations = editorState.relations.filter((relation) => relation.source.taskPageId !== relation.target.taskPageId);
      const retainedCrossPageRelations = savedCrossPageRelations.filter((relation) => [relation.source, relation.target].every((node) => node.taskPageId !== taskPage.id || importedNodeKeys.has(`${node.nodeType}:${node.nodeId}`)));
      const removedCrossPageRelationIds = new Set(savedCrossPageRelations.filter((relation) => !retainedCrossPageRelations.includes(relation)).map((relation) => relation.relationId));
      const affectedRemotePageIds = new Set(savedCrossPageRelations.filter((relation) => removedCrossPageRelationIds.has(relation.relationId)).flatMap((relation) => [relation.source.taskPageId, relation.target.taskPageId]).filter((id) => id !== taskPage.id));
      importRelationImpact = {
        count: removedCrossPageRelationIds.size,
        pageFileNames: taskPages.filter((page) => affectedRemotePageIds.has(page.id)).map((page) => page.fileName)
      };
      relations = [...promotePageEdges(taskPage.id, snapshot.document.edges), ...retainedCrossPageRelations];
      importLoadMessage = locals.messages.importSnapshotLoaded;
      initiallyDirty = true;
    }
  }

  return {
    taskId: params.taskId,
    taskPage,
    taskPages,
    targetPageSummaries,
    previousTaskPage: taskPageIndex > 0 ? taskPages[taskPageIndex - 1] : null,
    nextTaskPage: taskPageIndex >= 0 && taskPageIndex < taskPages.length - 1 ? taskPages[taskPageIndex + 1] : null,
    documentState,
    relations,
    savedPageState: editorState.page,
    savedRelations: editorState.relations,
    stateVersion: editorState.stateVersion,
    scopeFingerprint: editorState.scopeFingerprint,
    remoteNodeSummaries: editorState.remoteNodeSummaries,
    categories: listCategories(),
    aliases: listCategoryAliases(),
    relationTypes: listRelationTypes(),
    groupTypes: listGroupTypes(),
    relationTypeCompositeColors: listRelationTypeCompositeColors(),
    groupTypeCompositeColors: listGroupTypeCompositeColors(),
    relationTypeColorDefaults: retrieveRelationTypeColorDefaults(),
    groupTypeColorDefaults: retrieveGroupTypeColorDefaults(),
    importSources: listImportSources(),
    selectedImportSourceId: importSourceId,
    previewImport,
    importLoadMessage,
    initiallyDirty,
    importRelationImpact,
    workflowStatus: task?.workflowStatus ?? "pending",
    saveUrl: `/api/tasks/${params.taskId}/pages/${params.taskPageId}/annotations`,
    targetNodesUrlTemplate: `/api/tasks/${params.taskId}/pages/{taskPageId}/annotation-nodes`,
    vlmGraphTypeCandidateUrl: `/api/tasks/${params.taskId}/pages/${params.taskPageId}/vlm/graph-type-candidates`
  };
};
