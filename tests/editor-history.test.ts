import { describe, expect, it } from "vitest";
import {
  commitEditorSnapshot,
  createEditorHistory,
  isEditorHistoryDirty,
  markEditorHistorySaved,
  redoEditorHistory,
  undoEditorHistory
} from "../src/lib/annotation/editor-history";
import type { AnnotationEditorSnapshot } from "../src/lib/types/domain";

function snapshot(boxId = "box-1", text: string | null = null): AnnotationEditorSnapshot {
  return {
    boxes: [{ boxId, xyxyNormalized: [0.1, 0.2, 0.3, 0.4], categoryIds: [], confidence: 1, text }],
    groups: [],
    relations: []
  };
}

describe("annotation editor history", () => {
  it("undoes and redoes committed snapshots without mutating the input", () => {
    const initial = snapshot();
    const history = commitEditorSnapshot(createEditorHistory({ presentSnapshot: initial, savedSnapshot: initial }), snapshot("box-2"));

    const undone = undoEditorHistory(history);
    const redone = redoEditorHistory(undone);

    expect(undone.present.boxes[0].boxId).toBe("box-1");
    expect(redone.present.boxes[0].boxId).toBe("box-2");
    expect(initial.boxes[0].boxId).toBe("box-1");
  });

  it("drops the redo branch after a new commit", () => {
    const initial = snapshot();
    const changed = commitEditorSnapshot(createEditorHistory({ presentSnapshot: initial, savedSnapshot: initial }), snapshot("box-2"));
    const branched = commitEditorSnapshot(undoEditorHistory(changed), snapshot("box-3"));

    expect(branched.future).toEqual([]);
    expect(redoEditorHistory(branched)).toBe(branched);
  });

  it("keeps at most one hundred past snapshots", () => {
    let history = createEditorHistory({ presentSnapshot: snapshot("box-0"), savedSnapshot: snapshot("box-0") });
    for (let index = 1; index <= 105; index += 1) history = commitEditorSnapshot(history, snapshot(`box-${index}`));

    expect(history.past).toHaveLength(100);
    expect(history.past[0].boxes[0].boxId).toBe("box-5");
  });

  it("uses the saved snapshot fingerprint for dirty state across save, undo, and redo", () => {
    const initial = snapshot();
    const changedSnapshot = snapshot("box-1", "changed");
    const changed = commitEditorSnapshot(createEditorHistory({ presentSnapshot: initial, savedSnapshot: initial }), changedSnapshot);
    const saved = markEditorHistorySaved(changed, changedSnapshot);

    expect(isEditorHistoryDirty(changed)).toBe(true);
    expect(isEditorHistoryDirty(saved)).toBe(false);
    expect(isEditorHistoryDirty(undoEditorHistory(saved))).toBe(true);
    expect(isEditorHistoryDirty(redoEditorHistory(undoEditorHistory(saved)))).toBe(false);
  });

  it("does not mark edits made after an in-flight snapshot as saved", () => {
    const initial = snapshot();
    const sent = snapshot("box-1", "sent");
    const later = snapshot("box-1", "later");
    const edited = commitEditorSnapshot(commitEditorSnapshot(createEditorHistory({ presentSnapshot: initial, savedSnapshot: initial }), sent), later);

    expect(isEditorHistoryDirty(markEditorHistorySaved(edited, sent))).toBe(true);
  });

  it("does not create a history entry for a semantic no-op", () => {
    const initial = snapshot();
    const reordered = { ...initial, boxes: [{ ...initial.boxes[0], categoryIds: [] }] };
    const history = createEditorHistory({ presentSnapshot: initial, savedSnapshot: initial });

    expect(commitEditorSnapshot(history, reordered)).toBe(history);
  });
});
