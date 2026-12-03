import { hasOnlyKeys, isRecord } from "./annotation-payload";
import type { BoxConsideration } from "../types/domain";

export const considerationMemoLimit = 4000;
export const emptyConsiderationFingerprint = "none";

export type ConsiderationUpdate = { memo: string | null; baseFingerprint: string };

export function isConsiderationUpdate(value: unknown): value is ConsiderationUpdate {
  return isRecord(value) && hasOnlyKeys(value, ["memo", "baseFingerprint"])
    && (value.memo === null || (typeof value.memo === "string" && value.memo.length <= considerationMemoLimit))
    && typeof value.baseFingerprint === "string"
    && (value.baseFingerprint === emptyConsiderationFingerprint || /^[0-9a-f]{64}$/.test(value.baseFingerprint));
}

export function parseConsiderationResponse(value: unknown, boxId: string): { consideration: BoxConsideration | null } | null {
  if (!isRecord(value) || !hasOnlyKeys(value, ["consideration"])) return null;
  const record = value.consideration;
  if (record === null) return { consideration: null };
  if (!isRecord(record) || !hasOnlyKeys(record, ["boxId", "memo", "createdByUserId", "createdByDisplayName", "createdAt", "fingerprint"])) return null;
  if (record.boxId !== boxId || typeof record.memo !== "string" || record.memo.length > considerationMemoLimit
    || typeof record.createdByUserId !== "string" || record.createdByUserId.length === 0
    || typeof record.createdByDisplayName !== "string"
    || typeof record.createdAt !== "string" || !Number.isFinite(Date.parse(record.createdAt))
    || typeof record.fingerprint !== "string" || !/^[0-9a-f]{64}$/.test(record.fingerprint)) return null;
  return { consideration: { boxId, memo: record.memo, createdByUserId: record.createdByUserId, createdByDisplayName: record.createdByDisplayName, createdAt: record.createdAt, fingerprint: record.fingerprint } };
}
