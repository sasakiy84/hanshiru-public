// 設定画面とVLM実行時で、既定値と数値制約を共有する。
import type { Database } from "bun:sqlite";
import { getDatabase } from "../db";
import { retrieveSetting } from "../repositories/settings";

export const vlmSettingDefaults = {
  vlm_relation_base_url: "",
  vlm_relation_model: "google/gemma-4-12B-it",
  vlm_relation_timeout_ms: "30000",
  vlm_relation_image_fetch_timeout_ms: "10000",
  vlm_relation_image_max_bytes: "10485760",
};
export const maximumVlmTimeoutMs = 120_000;
export const maximumVlmImageBytes = 50 * 1024 * 1024;

type VlmLimitKey = "vlm_relation_timeout_ms" | "vlm_relation_image_fetch_timeout_ms" | "vlm_relation_image_max_bytes";
export type VlmSettings = {
  baseUrl: string;
  modelId: string;
  timeoutMs: number;
  imageFetchTimeoutMs: number;
  imageMaxBytes: number;
};

export function parseVlmLimit(value: string, maximum: number): number | null {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= maximum ? parsed : null;
}

export function retrieveVlmSettings(db: Database = getDatabase()): VlmSettings {
  const readLimit = (key: VlmLimitKey, maximum: number): number =>
    parseVlmLimit(retrieveSetting(key, vlmSettingDefaults[key], db), maximum) ?? Number(vlmSettingDefaults[key]);
  return {
    baseUrl: retrieveSetting("vlm_relation_base_url", vlmSettingDefaults.vlm_relation_base_url, db).trim(),
    modelId: retrieveSetting("vlm_relation_model", vlmSettingDefaults.vlm_relation_model, db).trim() || vlmSettingDefaults.vlm_relation_model,
    timeoutMs: readLimit("vlm_relation_timeout_ms", maximumVlmTimeoutMs),
    imageFetchTimeoutMs: readLimit("vlm_relation_image_fetch_timeout_ms", maximumVlmTimeoutMs),
    imageMaxBytes: readLimit("vlm_relation_image_max_bytes", maximumVlmImageBytes),
  };
}
