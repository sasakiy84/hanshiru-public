// VLM の自由度がある JSON 応答を、graph type candidate の内部型へ正規化する。
import type { VlmGraphTypeJudgeResult, VlmGraphTypeOption } from "$lib/types/domain";

export type VlmGraphTypeResponseParseResult =
  | { ok: true; result: VlmGraphTypeJudgeResult }
  | { ok: false; code: "vlm_invalid_response"; reason: string };

export function parseVlmGraphTypeResponse(rawText: string, typeOptions: VlmGraphTypeOption[]): VlmGraphTypeResponseParseResult {
  const jsonTexts = extractJsonObjectTexts(rawText);
  if (jsonTexts.length === 0) return { ok: false, code: "vlm_invalid_response", reason: "VLM response did not include a JSON object." };
  let sawJsonObject = false;
  for (const jsonText of jsonTexts) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      continue;
    }
    if (typeof parsed !== "object" || parsed === null) continue;
    sawJsonObject = true;
    const parsedCandidate = parseCandidateRecord(parsed as Record<string, unknown>, typeOptions, rawText);
    if (parsedCandidate.ok) return parsedCandidate;
  }
  return {
    ok: false,
    code: "vlm_invalid_response",
    reason: sawJsonObject ? "VLM response is missing typeIds." : "VLM response JSON could not be parsed.",
  };
}

function parseCandidateRecord(record: Record<string, unknown>, typeOptions: VlmGraphTypeOption[], rawText: string): VlmGraphTypeResponseParseResult {
  const matchedTypes = matchTypeOptions(
    record.typeIds ?? record.type_ids ?? record.relationTypeIds ?? record.relation_type_ids ?? record.groupTypeIds ?? record.group_type_ids,
    record.typeId ?? record.type_id ?? record.relationTypeId ?? record.relation_type_id ?? record.groupTypeId ?? record.group_type_id,
    record.typeName ?? record.type_name ?? record.relationTypeName ?? record.relation_type_name ?? record.groupTypeName ?? record.group_type_name,
    typeOptions,
  );
  const typeIdsValue = record.typeIds ?? record.type_ids ?? record.relationTypeIds ?? record.relation_type_ids ?? record.groupTypeIds ?? record.group_type_ids;
  const hasRecognizedTypeField = Array.isArray(typeIdsValue) || typeof (record.typeId ?? record.type_id ?? record.relationTypeId ?? record.relation_type_id ?? record.groupTypeId ?? record.group_type_id) === "string" || typeof (record.typeName ?? record.type_name ?? record.relationTypeName ?? record.relation_type_name ?? record.groupTypeName ?? record.group_type_name) === "string";
  if (!hasRecognizedTypeField) return { ok: false, code: "vlm_invalid_response", reason: "VLM response is missing typeIds." };
  const typeName = matchedTypes.map((typeOption: VlmGraphTypeOption) => typeOption.name).join(" + ") || stringOrNull(record.typeName ?? record.type_name ?? record.relationTypeName ?? record.relation_type_name ?? record.groupTypeName ?? record.group_type_name);
  return {
    ok: true,
    result: {
      typeIds: matchedTypes.map((typeOption: VlmGraphTypeOption) => typeOption.id),
      typeName,
      confidence: normalizeConfidence(record.confidence),
      reason: truncateReason(typeof record.reason === "string" ? record.reason : ""),
      rawText,
    },
  };
}

function extractJsonObjectTexts(rawText: string): string[] {
  const trimmed = rawText.trim();
  const jsonTexts: string[] = [];
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) jsonTexts.push(trimmed);
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced !== null) {
    const fencedText = fenced[1].trim();
    if (fencedText.startsWith("{") && fencedText.endsWith("}")) jsonTexts.push(fencedText);
  }
  let start = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = 0; index < rawText.length; index += 1) {
    const character = rawText[index];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (character === "\\") {
        escaped = true;
      } else if (character === "\"") {
        inString = false;
      }
      continue;
    }
    if (character === "\"") {
      inString = true;
      continue;
    }
    if (character === "{") {
      if (depth === 0) start = index;
      depth += 1;
      continue;
    }
    if (character !== "}" || depth === 0) continue;
    depth -= 1;
    if (depth === 0 && start !== -1) {
      jsonTexts.push(rawText.slice(start, index + 1));
      start = -1;
    }
  }
  return [...new Set(jsonTexts)];
}

function matchTypeOptions(typeIds: unknown, typeId: unknown, typeName: unknown, typeOptions: VlmGraphTypeOption[]): VlmGraphTypeOption[] {
  if (Array.isArray(typeIds)) {
    const matched = typeIds
      .map((value: unknown): VlmGraphTypeOption | null => typeof value === "string" ? (typeOptions.find((typeOption: VlmGraphTypeOption) => typeOption.id === value) ?? null) : null)
      .filter((typeOption: VlmGraphTypeOption | null): typeOption is VlmGraphTypeOption => typeOption !== null);
    return typeOptions.filter((typeOption: VlmGraphTypeOption) => matched.some((matchedType: VlmGraphTypeOption) => matchedType.id === typeOption.id));
  }
  const matched = matchTypeOption(typeId, typeName, typeOptions);
  return matched === null ? [] : [matched];
}

function matchTypeOption(typeId: unknown, typeName: unknown, typeOptions: VlmGraphTypeOption[]): VlmGraphTypeOption | null {
  if (typeof typeId === "string") {
    const byId = typeOptions.find((typeOption: VlmGraphTypeOption) => typeOption.id === typeId);
    if (byId !== undefined) return byId;
  }
  if (typeof typeName !== "string") return null;
  const typeNameLower = typeName.toLowerCase();
  return typeOptions.find((typeOption: VlmGraphTypeOption) => typeOption.name.toLowerCase() === typeNameLower) ?? null;
}

function normalizeConfidence(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function truncateReason(value: string): string {
  return value.length <= 240 ? value : value.slice(0, 240);
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}
