export type UserRole = "admin" | "annotator";
export type WorkflowStatus = "pending" | "in_progress" | "submitted" | "reviewed" | "blocked";
export type LocaleCode = "ja" | "en";

export type CurrentUser = {
  id: string;
  loginId: string;
  displayName: string;
  role: UserRole;
  locale: LocaleCode | null;
};

export type ActivityEventCode =
  | "annotation.saved"
  | "annotation.consideration.updated"
  | "task.submitted"
  | "session.login"
  | "session.logout"
  | "preference.locale.updated"
  | "page.navigated"
  | "admin.user.created"
  | "admin.user.updated"
  | "account.password.regenerated"
  | "admin.user.password.regenerated"
  | "admin.category.created"
  | "admin.category.updated"
  | "admin.category_settings.updated"
  | "admin.category_alias.created"
  | "admin.category_alias.updated"
  | "admin.relation_type.created"
  | "admin.relation_type.updated"
  | "admin.group_type.created"
  | "admin.group_type.updated"
  | "admin.relation_type_color_defaults.updated"
  | "admin.group_type_color_defaults.updated"
  | "admin.relation_type_composite_color.created"
  | "admin.relation_type_composite_color.updated"
  | "admin.group_type_composite_color.created"
  | "admin.group_type_composite_color.updated"
  | "admin.settings.updated"
  | "admin.metadata.imported"
  | "admin.import_source.created"
  | "admin.import_source.updated"
  | "admin.annotation_snapshots.imported"
  | "admin.task.created"
  | "admin.task.assigned"
  | "admin.task.reviewed"
  | "admin.task.returned"
  | "admin.task.blocked"
  | "admin.task.unblocked"
  | "admin.review_comment.created"
  | "admin.task_page.returned_to_edit";

export type UserActivityLogRecord = {
  id: string;
  actorUserId: string;
  actorLoginId: string;
  actorDisplayName: string;
  eventCode: ActivityEventCode;
  httpMethod: "POST" | "PUT" | "PATCH" | "DELETE" | null;
  routeId: string | null;
  path: string;
  sourcePath: string | null;
  taskId: string | null;
  taskPageId: string | null;
  createdAt: string;
};

export type DocumentRecord = {
  id: string;
  folderName: string;
  title: string;
  creator: string;
  repository: string;
  collectionName: string;
  documentType: string;
  thumbnailFileName: string;
  pageCount: number;
};

export type DocumentPageRecord = {
  id: string;
  documentId: string;
  fileName: string;
  pageOrder: number;
  width: number | null;
  height: number | null;
};

export type MetadataDocumentInput = {
  folderName: string;
  title: string;
  creator: string;
  repository: string;
  collectionName: string;
  documentType: string;
  thumbnailFileName: string;
  pages: Array<{ fileName: string; pageOrder: number; width: number | null; height: number | null }>;
};

export type MetadataDocumentField = "title" | "creator" | "repository" | "collectionName" | "documentType" | "thumbnailFileName" | "pageCount";
export type MetadataChangeStatus = "added" | "updated" | "unchanged" | "retained";
export type MetadataChangeCounts = Record<MetadataChangeStatus, number>;
export type MetadataDocumentChange = {
  folderName: string;
  status: MetadataChangeStatus;
  fields: Array<{ field: MetadataDocumentField; before: string | number | null; after: string | number }>;
  pages: Array<{ fileName: string; status: Exclude<MetadataChangeStatus, "unchanged">; beforeOrder: number | null; afterOrder: number }>;
  unchangedPageCount: number;
};
export type MetadataImportPreview = {
  fingerprint: string;
  counts: { documents: MetadataChangeCounts; pages: MetadataChangeCounts };
  documents: MetadataDocumentChange[];
};


export type AnnotationCategory = {
  id: string;
  name: string;
  colorMain: string;
  colorBackground: string;
  colorText: string;
  descriptionMarkdown: string;
  sortOrder: number;
  isSelectable: boolean;
};

export type AnnotationCategoryAlias = {
  id: string;
  name: string;
  descriptionMarkdown: string;
  sortOrder: number;
  isSelectable: boolean;
  categoryIds: string[];
};

export type AnnotationBox = {
  boxId: string;
  xyxyNormalized: [number, number, number, number];
  categoryIds: string[];
  confidence: number;
  text: string | null;
};

export type AnnotationRelationType = {
  id: string;
  name: string;
  descriptionMarkdown: string;
  colorMain: string;
  sortOrder: number;
  isSelectable: boolean;
};

export type AnnotationGroupType = {
  id: string;
  name: string;
  descriptionMarkdown: string;
  colorMain: string;
  sortOrder: number;
  isSelectable: boolean;
};

export type GraphTypeCompositeColor = {
  id: string;
  typeIds: string[];
  colorMain: string;
  sortOrder: number;
};

export type GraphTypeColorDefaults = {
  untypedColorMain: string;
  unmatchedCompositeColorMain: string;
};

export type AnnotationGraphGroupMember =
  | { memberId: string; memberType: "box"; memberBoxId: string; memberOrder: number }
  | { memberId: string; memberType: "group"; memberGroupId: string; memberOrder: number };

export type AnnotationGraphGroup = {
  groupId: string;
  groupTypeIds: string[];
  members: AnnotationGraphGroupMember[];
};

export type AnnotationGraphNode =
  | { nodeType: "box"; boxId: string }
  | { nodeType: "group"; groupId: string };

export type AnnotationGraphEdge = {
  edgeId: string;
  relationTypeIds: string[];
  source: AnnotationGraphNode;
  target: AnnotationGraphNode;
};

export type AnnotationNodeRef =
  | { taskPageId: string; nodeType: "box"; nodeId: string }
  | { taskPageId: string; nodeType: "group"; nodeId: string };

export type AnnotationRelation = {
  relationId: string;
  relationTypeIds: string[];
  source: AnnotationNodeRef;
  target: AnnotationNodeRef;
};

export type AnnotationPageState = {
  taskPageId: string;
  boxes: AnnotationBox[];
  groups: AnnotationGraphGroup[];
};

export type AnnotationNodePreview = {
  imageUrl: string;
  imageWidth: number | null;
  imageHeight: number | null;
  xyxyNormalized: AnnotationBox["xyxyNormalized"];
};

export type AnnotationRemoteNodeSummary = {
  node: AnnotationNodeRef;
  taskPageOrder: number;
  pageFileName: string;
  label: string;
  text: string | null;
  preview: AnnotationNodePreview | null;
};

export type AnnotationTaskEditorState = {
  stateVersion: number;
  scopeFingerprint: string;
  page: AnnotationPageState;
  relations: AnnotationRelation[];
  remoteNodeSummaries: AnnotationRemoteNodeSummary[];
};

export type AnnotationEditorSnapshot = {
  boxes: AnnotationBox[];
  groups: AnnotationGraphGroup[];
  relations: AnnotationRelation[];
};

export type AnnotationDocument = {
  documentFolder: string;
  pageFileName: string;
  imageUrl: string;
  imageWidth: number | null;
  imageHeight: number | null;
  boxes: AnnotationBox[];
  groups: AnnotationGraphGroup[];
  edges: AnnotationGraphEdge[];
};

export type AnnotationPreviewResponse = {
  documentState: AnnotationDocument;
  selectedTarget: string;
  selectedTask: { taskId: string; taskPageId: string } | null;
  relations: AnnotationRelation[];
};

export type AnnotationTask = {
  id: string;
  documentId: string;
  documentTitle: string;
  assigneeUserId: string;
  assigneeDisplayName: string;
  workflowStatus: WorkflowStatus;
  blockedFromStatus: "pending" | "in_progress" | null;
  dueAt: string | null;
  note: string;
  lastSavedAt: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
};

export type AnnotationTaskPage = {
  id: string;
  documentFolder: string;
  taskId: string;
  documentPageId: string;
  fileName: string;
  taskPageOrder: number;
  lastSavedAt: string | null;
};

export type AnnotationImportSource = {
  directoryPath: string;
  id: string;
  name: string;
};

export type AnnotationImportCandidate = {
  importSourceId: string;
  documentPageId: string;
  document: AnnotationDocument;
};

export type AdminPreviewOption =
  | {
      kind: "import_candidate";
      label: string;
      importSourceId: string;
    }
  | {
      kind: "task_page_state";
      label: string;
      taskId: string;
      taskPageId: string;
      workflowStatus: WorkflowStatus;
      savedAt: string;
    };

export type AnnotationSaveRequest = {
  contractVersion: 2;
  baseStateVersion: number;
  baseScopeFingerprint: string;
  boxes: AnnotationBox[];
  groups: AnnotationGraphGroup[];
  relations: AnnotationRelation[];
};

export type AnnotationSaveResponse = {
  unchanged: boolean;
  stateVersion: number;
  scopeFingerprint: string;
  savedAt: string | null;
};

export type BoxConsideration = {
  boxId: string;
  memo: string;
  createdByUserId: string;
  createdByDisplayName: string;
  createdAt: string;
  fingerprint: string;
};

export type BoxConsiderationSummary = BoxConsideration & {
  taskId: string;
  taskPageId: string;
  documentTitle: string;
  fileName: string;
  pageNumber: number;
  imageUrl: string;
  imageWidth: number | null;
  imageHeight: number | null;
  xyxyNormalized: AnnotationBox["xyxyNormalized"];
};

export type AnnotationTargetPageResponse = {
  stateVersion: number;
  taskPage: Pick<AnnotationTaskPage, "id" | "fileName" | "taskPageOrder">;
  document: Pick<AnnotationDocument, "imageUrl" | "imageWidth" | "imageHeight" | "boxes" | "groups">;
};

export type AnnotationTargetPageSummary = {
  taskPage: Pick<AnnotationTaskPage, "id" | "fileName" | "taskPageOrder">;
  imageUrl: string;
  imageWidth: number | null;
  imageHeight: number | null;
  boxCount: number;
};

export type VlmGraphTypeOption = {
  id: string;
  name: string;
  descriptionMarkdown: string;
};

export type VlmGraphTypePromptNode =
  | {
      nodeType: "box";
      boxId: string;
      label: string;
      xyxyInCrop: [number, number, number, number];
      text: string | null;
      categoryNames: string[];
    }
  | {
      nodeType: "group";
      groupId: string;
      label: string;
      xyxyInCrop: [number, number, number, number];
      memberBoxIds: string[];
    };

export type VlmCrossPageGraphTypePromptNode = VlmGraphTypePromptNode & {
  taskPageId: string;
  pageLabel: string;
};

export type VlmGraphTypePromptTarget =
  | {
      kind: "edge";
      edgeId: string;
      sourceNode: VlmGraphTypePromptNode;
      targetNode: VlmGraphTypePromptNode;
    }
  | {
      kind: "group";
      groupId: string;
      groupNode: VlmGraphTypePromptNode;
      memberNodes: VlmGraphTypePromptNode[];
    }
  | {
      kind: "crossPageRelation";
      relationId: string;
      sourceNode: VlmCrossPageGraphTypePromptNode;
      targetNode: VlmCrossPageGraphTypePromptNode;
    };

export type VlmGraphTypeJudgeInput = {
  modelId: string;
  imagePngBase64: string;
  target: VlmGraphTypePromptTarget;
  typeOptions: VlmGraphTypeOption[];
  language: LocaleCode;
};

export type VlmGraphTypeJudgeResult = {
  typeIds: string[];
  typeName: string | null;
  confidence: number;
  reason: string;
  rawText: string;
};

export type VlmGraphTypePromptPreview = {
  imageDataUrl: string;
  systemPrompt: string;
  userPrompt: string;
  target: VlmGraphTypePromptTarget;
  typeOptions: VlmGraphTypeOption[];
};

export type VlmGraphTypeCandidateRequest =
  | {
      target:
        | { kind: "edge"; edgeId: string }
        | { kind: "group"; groupId: string };
      imageWidth: number;
      imageHeight: number;
      boxes: AnnotationBox[];
      groups: AnnotationGraphGroup[];
      edges: AnnotationGraphEdge[];
    }
  | {
      target: { kind: "crossPageRelation"; relationId: string };
      stateVersion: number;
    };

export type VlmGraphTypeCandidateResponse = {
  candidate: VlmGraphTypeJudgeResult;
  promptPreview: VlmGraphTypePromptPreview;
};

export type ErrorResponse = {
  error: {
    code: string;
    reason: string;
  };
};
