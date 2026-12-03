import type { AnnotationBox, WorkflowStatus } from "$lib/types/domain";

export type AnnotationCommand =
  | { code: "selection.clear"; payload: Record<string, never> }
  | { code: "category.toggleAllVisibility"; payload: Record<string, never> }
  | { code: "box.deleteSelected"; payload: Record<string, never> }
  | { code: "box.copySelectedTemplate"; payload: Record<string, never> }
  | { code: "viewport.zoomIn"; payload: { anchor: null } }
  | { code: "viewport.zoomOut"; payload: { anchor: null } }
  | { code: "viewport.reset"; payload: Record<string, never> }
  | { code: "page.goPrevious"; payload: Record<string, never> }
  | { code: "page.goNext"; payload: Record<string, never> }
  | { code: "annotation.undo"; payload: Record<string, never> }
  | { code: "annotation.redo"; payload: Record<string, never> }
  | { code: "annotation.save"; payload: Record<string, never> };

export type AnnotationBoxTemplate = {
  widthNormalized: number;
  heightNormalized: number;
  categoryIds: string[];
};

export type KeyboardCommandInput = {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey?: boolean;
  targetTagName: string | null;
  selectedBoxCount: number;
  workflowStatus: WorkflowStatus;
  readonly: boolean;
  dirty: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  targetIsContentEditable?: boolean;
};

export function buildAnnotationCommandFromKeyboard(input: KeyboardCommandInput): AnnotationCommand | null {
  // 入力中のショートカット暴発を避けるため、フォーム要素に focus があるときは canvas command を作らない。
  if (isEditableElement(input.targetTagName) || input.targetIsContentEditable === true) {
    return null;
  }

  const primaryModifier = input.ctrlKey || input.metaKey;
  if (
    primaryModifier && input.key.toLowerCase() === "a" &&
    !input.shiftKey && !input.altKey
  ) {
    return { code: "category.toggleAllVisibility", payload: {} };
  }
  if (primaryModifier && input.key.toLowerCase() === "z" && canEdit(input.workflowStatus, input.readonly)) {
    if (input.shiftKey && input.canRedo === true) return { code: "annotation.redo", payload: {} };
    if (!input.shiftKey && input.canUndo === true) return { code: "annotation.undo", payload: {} };
  }
  if (input.ctrlKey && input.key.toLowerCase() === "y" && input.canRedo === true && canEdit(input.workflowStatus, input.readonly)) {
    return { code: "annotation.redo", payload: {} };
  }
  if (primaryModifier && input.key.toLowerCase() === "s" && input.dirty && canEdit(input.workflowStatus, input.readonly)) {
    return { code: "annotation.save", payload: {} };
  }
  if (primaryModifier && input.key.toLowerCase() === "c" && input.selectedBoxCount === 1) {
    return { code: "box.copySelectedTemplate", payload: {} };
  }
  if (primaryModifier && input.key === "ArrowLeft") {
    return { code: "page.goPrevious", payload: {} };
  }
  if (primaryModifier && input.key === "ArrowRight") {
    return { code: "page.goNext", payload: {} };
  }
  if ((input.key === "Backspace" || input.key === "Delete") && input.selectedBoxCount > 0 && canEdit(input.workflowStatus, input.readonly)) {
    return { code: "box.deleteSelected", payload: {} };
  }
  if (input.key === "Escape") {
    return { code: "selection.clear", payload: {} };
  }
  if (input.key === "+" || input.key === "=") {
    return { code: "viewport.zoomIn", payload: { anchor: null } };
  }
  if (input.key === "-") {
    return { code: "viewport.zoomOut", payload: { anchor: null } };
  }
  if (input.key === "0") {
    return { code: "viewport.reset", payload: {} };
  }
  return null;
}

export function canEdit(workflowStatus: WorkflowStatus, readonly: boolean): boolean {
  return !readonly && (workflowStatus === "pending" || workflowStatus === "in_progress");
}

// Ctrl+C は box 自体を clipboard に入れず、次のダブルクリックで同じサイズとカテゴリを再利用するための template として扱う。
export function buildAnnotationBoxTemplateFromSelection(box: AnnotationBox | null): AnnotationBoxTemplate | null {
  // 選択中 box から、次に作る box のサイズとカテゴリだけをコピー用 template として取り出す。
  if (box === null) return null;
  const [x1, y1, x2, y2] = box.xyxyNormalized;
  return {
    widthNormalized: Math.max(0, x2 - x1),
    heightNormalized: Math.max(0, y2 - y1),
    categoryIds: [...box.categoryIds]
  };
}

function isEditableElement(tagName: string | null): boolean {
  return tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT";
}
