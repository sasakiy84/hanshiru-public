import type { AnnotationEditorSnapshot } from "$lib/types/domain";

export type AnnotationEditorHistory = {
  past: AnnotationEditorSnapshot[];
  present: AnnotationEditorSnapshot;
  future: AnnotationEditorSnapshot[];
  savedFingerprint: string;
};

export function createEditorHistory(input: {
  presentSnapshot: AnnotationEditorSnapshot;
  savedSnapshot: AnnotationEditorSnapshot;
}): AnnotationEditorHistory {
  return {
    past: [],
    present: cloneSnapshot(input.presentSnapshot),
    future: [],
    savedFingerprint: fingerprintEditorSnapshot(input.savedSnapshot)
  };
}

export function commitEditorSnapshot(history: AnnotationEditorHistory, nextSnapshot: AnnotationEditorSnapshot, limit = 100): AnnotationEditorHistory {
  const next = cloneSnapshot(nextSnapshot);
  if (fingerprintEditorSnapshot(history.present) === fingerprintEditorSnapshot(next)) return history;
  const past = [...history.past, history.present];
  return {
    past: past.slice(Math.max(0, past.length - Math.max(0, limit))),
    present: next,
    future: [],
    savedFingerprint: history.savedFingerprint
  };
}

export function undoEditorHistory(history: AnnotationEditorHistory): AnnotationEditorHistory {
  const previous = history.past.at(-1);
  if (previous === undefined) return history;
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
    savedFingerprint: history.savedFingerprint
  };
}

export function redoEditorHistory(history: AnnotationEditorHistory): AnnotationEditorHistory {
  const next = history.future[0];
  if (next === undefined) return history;
  return {
    past: [...history.past, history.present],
    present: next,
    future: history.future.slice(1),
    savedFingerprint: history.savedFingerprint
  };
}

export function markEditorHistorySaved(history: AnnotationEditorHistory, savedSnapshot: AnnotationEditorSnapshot): AnnotationEditorHistory {
  return { ...history, savedFingerprint: fingerprintEditorSnapshot(savedSnapshot) };
}

export function isEditorHistoryDirty(history: AnnotationEditorHistory): boolean {
  return fingerprintEditorSnapshot(history.present) !== history.savedFingerprint;
}

export function fingerprintEditorSnapshot(snapshot: AnnotationEditorSnapshot): string {
  return JSON.stringify(canonicalSnapshot(snapshot));
}

function canonicalSnapshot(snapshot: AnnotationEditorSnapshot): AnnotationEditorSnapshot {
  return {
    boxes: snapshot.boxes.map((box) => ({ ...box, xyxyNormalized: [...box.xyxyNormalized] as [number, number, number, number], categoryIds: [...box.categoryIds].sort() })).sort((left, right) => left.boxId.localeCompare(right.boxId)),
    groups: snapshot.groups.map((group) => ({
      ...group,
      groupTypeIds: [...group.groupTypeIds].sort(),
      members: group.members.map((member) => ({ ...member })).sort((left, right) => left.memberOrder - right.memberOrder || left.memberId.localeCompare(right.memberId))
    })).sort((left, right) => left.groupId.localeCompare(right.groupId)),
    relations: snapshot.relations.map((relation) => ({
      ...relation,
      relationTypeIds: [...relation.relationTypeIds].sort(),
      source: { ...relation.source },
      target: { ...relation.target }
    })).sort((left, right) => left.relationId.localeCompare(right.relationId))
  };
}

function cloneSnapshot(snapshot: AnnotationEditorSnapshot): AnnotationEditorSnapshot {
  return canonicalSnapshot(snapshot);
}
