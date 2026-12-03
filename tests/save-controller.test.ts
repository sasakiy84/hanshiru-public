import { describe, expect, it } from "vitest";
import {
  createAnnotationSaveController,
  type AnnotationSaveFailure,
  type AnnotationSaveFetch,
  type AnnotationSaveState,
} from "../src/lib/annotation/save-controller";
import {
  commitEditorSnapshot,
  createEditorHistory,
  isEditorHistoryDirty,
  markEditorHistorySaved,
  undoEditorHistory,
} from "../src/lib/annotation/editor-history";
import type { AnnotationEditorSnapshot } from "../src/lib/types/domain";

const empty: AnnotationEditorSnapshot = {
  boxes: [],
  groups: [],
  relations: [],
};
const initial: AnnotationEditorSnapshot = {
  ...empty,
  boxes: [
    {
      boxId: "box",
      xyxyNormalized: [0.1, 0.1, 0.3, 0.3],
      categoryIds: [],
      confidence: 1,
      text: "first",
    },
  ],
};
function success(version: number, unchanged = false): Response {
  return Response.json({
    unchanged,
    stateVersion: version,
    scopeFingerprint: String(version).repeat(64),
    savedAt: unchanged ? null : "saved",
  });
}
type SaveHarness = {
  save: () => Promise<boolean>;
  state: Omit<AnnotationSaveState, "dirty">;
  failures: AnnotationSaveFailure[];
  saved: AnnotationEditorSnapshot[];
  dirty: () => boolean;
  edit: (snapshot: AnnotationEditorSnapshot) => void;
  undo: () => void;
};
function harness(
  transport: AnnotationSaveFetch,
  afterSaved?: () => Promise<void>,
): SaveHarness {
  let history = commitEditorSnapshot(
    createEditorHistory({ presentSnapshot: empty, savedSnapshot: empty }),
    initial,
  );
  const state: Omit<AnnotationSaveState, "dirty"> = {
    canSave: true,
    url: "/save",
    stateVersion: 0,
    scopeFingerprint: "0".repeat(64),
  };
  const failures: AnnotationSaveFailure[] = [];
  const saved: AnnotationEditorSnapshot[] = [];
  const controller = createAnnotationSaveController({
    readState: () => ({ ...state, dirty: isEditorHistoryDirty(history) }),
    readSnapshot: () => structuredClone(history.present),
    fetch: transport,
    onFailure: (failure) => {
      failures.push(failure);
      if (failure.kind === "conflict") state.canSave = false;
    },
    onSaved: async (response, snapshot) => {
      state.stateVersion = response.stateVersion;
      state.scopeFingerprint = response.scopeFingerprint;
      history = markEditorHistorySaved(history, snapshot);
      saved.push(snapshot);
      await afterSaved?.();
    },
  });
  return {
    ...controller,
    state,
    failures,
    saved,
    dirty: (): boolean => isEditorHistoryDirty(history),
    edit: (snapshot: AnnotationEditorSnapshot): void => {
      history = commitEditorSnapshot(history, snapshot);
    },
    undo: (): void => {
      history = undoEditorHistory(history);
    },
  };
}

describe("annotation save controller", () => {
  it("shares a pending save and sends the captured snapshot once", async () => {
    const response = Promise.withResolvers<Response>();
    const requests: unknown[] = [];
    const editor = harness(async (_url, init) => {
      requests.push(JSON.parse(String(init.body)));
      return response.promise;
    });
    const first = editor.save();
    expect(editor.save()).toBe(first);
    response.resolve(success(1));
    expect(await first).toBe(true);
    expect(requests).toEqual([
      {
        contractVersion: 2,
        baseStateVersion: 0,
        baseScopeFingerprint: "0".repeat(64),
        ...initial,
      },
    ]);
    expect(editor.dirty()).toBe(false);
  });

  it("saves edits made during the request using the updated version and scope fingerprint", async () => {
    const response = Promise.withResolvers<Response>();
    const requests: unknown[] = [];
    const editor = harness(async (_url, init) => {
      requests.push(JSON.parse(String(init.body)));
      return requests.length === 1 ? response.promise : success(2);
    });
    const saving = editor.save();
    const next = {
      ...initial,
      boxes: [{ ...initial.boxes[0], text: "second" }],
    };
    editor.edit(next);
    response.resolve(success(1));
    expect(await saving).toBe(true);
    expect(requests).toHaveLength(2);
    expect(requests[1]).toEqual({
      contractVersion: 2,
      baseStateVersion: 1,
      baseScopeFingerprint: "1".repeat(64),
      ...next,
    });
    expect(editor.saved).toEqual([initial, next]);
    expect(editor.dirty()).toBe(false);
  });

  it("persists an undo made while the previous snapshot is being saved", async () => {
    const response = Promise.withResolvers<Response>();
    const requests: unknown[] = [];
    const editor = harness(async (_url, init) => {
      requests.push(JSON.parse(String(init.body)));
      return requests.length === 1 ? response.promise : success(2);
    });
    const saving = editor.save();
    editor.undo();
    response.resolve(success(1));
    expect(await saving).toBe(true);
    expect(requests[1]).toMatchObject({
      boxes: [],
      groups: [],
      relations: [],
      baseStateVersion: 1,
    });
    expect(editor.dirty()).toBe(false);
  });

  it("keeps edits after a network failure and permits a new attempt", async () => {
    let calls = 0;
    const editor = harness(async () => {
      if (++calls === 1) throw new Error("offline");
      return success(1);
    });
    expect(await editor.save()).toBe(false);
    expect(editor.dirty()).toBe(true);
    expect(editor.state.stateVersion).toBe(0);
    expect(editor.failures).toEqual([{ kind: "error", reason: null }]);
    expect(await editor.save()).toBe(true);
    expect(calls).toBe(2);
  });

  it("stops after a conflict and blocks further requests until the editor permits saving", async () => {
    let calls = 0;
    const editor = harness(async () => {
      calls += 1;
      return new Response(null, { status: 409 });
    });
    expect(await editor.save()).toBe(false);
    expect(await editor.save()).toBe(false);
    expect(calls).toBe(1);
    expect(editor.failures).toEqual([{ kind: "conflict" }]);
    expect(editor.dirty()).toBe(true);
  });

  it("preserves the server's unknown-category explanation", async () => {
    const editor = harness(async () =>
      Response.json(
        {
          error: {
            code: "unknown_categories",
            reason: "Register the label first.",
          },
        },
        { status: 400 },
      ),
    );
    expect(await editor.save()).toBe(false);
    expect(editor.failures).toEqual([
      { kind: "error", reason: "Register the label first." },
    ]);
    expect(editor.dirty()).toBe(true);
  });

  it.each([
    () => new Response("{broken"),
    () => Response.json({ stateVersion: "invalid" }),
    () => new Response("failed", { status: 500 }),
  ])(
    "keeps edits when the response cannot be accepted %#",
    async (response) => {
      const editor = harness(async () => response());
      expect(await editor.save()).toBe(false);
      expect(editor.dirty()).toBe(true);
      expect(editor.failures).toEqual([{ kind: "error", reason: null }]);
      expect(editor.saved).toEqual([]);
    },
  );

  it("handles an unchanged save as a successful baseline update", async () => {
    const editor = harness(async () => success(1, true));
    expect(await editor.save()).toBe(true);
    expect(editor.dirty()).toBe(false);
  });

  it("avoids requests for read-only, clean, or missing-URL states", async () => {
    const editor = harness(async () => {
      throw new Error("Request must not be sent");
    });
    editor.state.canSave = false;
    expect(await editor.save()).toBe(false);
    editor.state.canSave = true;
    editor.state.url = null;
    expect(await editor.save()).toBe(false);
    editor.undo();
    expect(await editor.save()).toBe(true);
    expect(editor.failures).toEqual([]);
  });

  it("waits for finalization and succeeds when finalization makes the task read-only", async () => {
    const completed = Promise.withResolvers<void>();
    const applied = Promise.withResolvers<void>();
    const editor = harness(
      async () => success(1),
      async () => {
        applied.resolve();
        await completed.promise;
        editor.state.canSave = false;
      },
    );
    let finished = false;
    const saving = editor.save().then((result) => {
      finished = true;
      return result;
    });
    await applied.promise;
    expect(finished).toBe(false);
    completed.resolve();
    expect(await saving).toBe(true);
  });
});
