// 保存要求を直列化し、送信中の追加編集も最新の競合情報で続けて保存する。
import {
  parseAnnotationSaveError,
  parseAnnotationSaveResponse,
} from "./save-response";
import type {
  AnnotationEditorSnapshot,
  AnnotationSaveRequest,
  AnnotationSaveResponse,
} from "../types/domain";

export type AnnotationSaveState = {
  canSave: boolean;
  dirty: boolean;
  url: string | null;
  stateVersion: number;
  scopeFingerprint: string;
};
export type AnnotationSaveFailure =
  | { kind: "conflict" }
  | { kind: "error"; reason: string | null };
export type AnnotationSaveFetch = (
  url: string,
  init: RequestInit,
) => Promise<Response>;

type SaveResult =
  | { ok: true; response: AnnotationSaveResponse }
  | { ok: false; failure: AnnotationSaveFailure };

export function createAnnotationSaveController(options: {
  readState: () => AnnotationSaveState;
  readSnapshot: () => AnnotationEditorSnapshot;
  onSaved: (
    response: AnnotationSaveResponse,
    snapshot: AnnotationEditorSnapshot,
  ) => Promise<void>;
  onFailure: (failure: AnnotationSaveFailure) => void;
  fetch?: AnnotationSaveFetch;
}): { save: () => Promise<boolean> } {
  let inFlight: Promise<boolean> | null = null;
  const transport = options.fetch ?? globalThis.fetch;
  return {
    save: (): Promise<boolean> => {
      if (!options.readState().canSave) return Promise.resolve(false);
      if (inFlight !== null) return inFlight;
      inFlight = savePendingEdits().finally(() => {
        inFlight = null;
      });
      return inFlight;
    },
  };

  async function savePendingEdits(): Promise<boolean> {
    while (true) {
      const state = options.readState();
      if (!state.canSave) return false;
      if (!state.dirty) return true;
      if (state.url === null) return false;
      const snapshot = options.readSnapshot();
      const payload: AnnotationSaveRequest = {
        contractVersion: 2,
        baseStateVersion: state.stateVersion,
        baseScopeFingerprint: state.scopeFingerprint,
        boxes: snapshot.boxes,
        groups: snapshot.groups,
        relations: snapshot.relations,
      };
      const result = await sendSave(state.url, payload);
      if (!result.ok) {
        options.onFailure(result.failure);
        return false;
      }
      await options.onSaved(result.response, snapshot);
      if (!options.readState().dirty) return true;
    }
  }

  async function sendSave(
    url: string,
    payload: AnnotationSaveRequest,
  ): Promise<SaveResult> {
    let response: Response;
    try {
      response = await transport(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
    } catch {
      return { ok: false, failure: { kind: "error", reason: null } };
    }
    if (response.status === 409)
      return { ok: false, failure: { kind: "conflict" } };
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      return { ok: false, failure: { kind: "error", reason: null } };
    }
    if (!response.ok)
      return {
        ok: false,
        failure: { kind: "error", reason: parseAnnotationSaveError(body) },
      };
    const parsed = parseAnnotationSaveResponse(body);
    return parsed === null
      ? { ok: false, failure: { kind: "error", reason: null } }
      : { ok: true, response: parsed };
  }
}
