// VLM の自由度がある JSON 応答を、relation candidate の内部型へ正規化する。
import type { VlmRelationJudgeResult, VlmRelationTypeOption } from "$lib/types/domain";

export type VlmRelationResponseParseResult =
  | { ok: true; result: VlmRelationJudgeResult }
  | { ok: false; code: "vlm_invalid_response"; reason: string };

export function parseVlmRelationResponse(rawText: string, relationTypes: VlmRelationTypeOption[]): VlmRelationResponseParseResult {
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
    const parsedCandidate = parseCandidateRecord(parsed as Record<string, unknown>, relationTypes, rawText);
    if (parsedCandidate.ok) return parsedCandidate;
  }
  return {
    ok: false,
    code: "vlm_invalid_response",
    reason: sawJsonObject ? "VLM response is missing hasRelation." : "VLM response JSON could not be parsed.",
  };
}

function parseCandidateRecord(record: Record<string, unknown>, relationTypes: VlmRelationTypeOption[], rawText: string): VlmRelationResponseParseResult {
  const hasRelationValue = record.hasRelation ?? record.has_relation;
  const hasRelation = typeof hasRelationValue === "boolean" ? hasRelationValue : null;
  if (hasRelation === null) return { ok: false, code: "vlm_invalid_response", reason: "VLM response is missing hasRelation." };
  const relationTypeIds = record.relationTypeIds ?? record.relation_type_ids;
  const relationTypeId = record.relationTypeId ?? record.relation_type_id;
  const relationTypeName = record.relationTypeName ?? record.relation_type_name;
  const matchedRelationTypes = matchRelationTypes(relationTypeIds, relationTypeId, relationTypeName, relationTypes);
  return {
    ok: true,
    result: {
      hasRelation,
      relationTypeIds: hasRelation ? matchedRelationTypes.map((relationType: VlmRelationTypeOption) => relationType.id) : [],
      relationTypeName: hasRelation ? (matchedRelationTypes.map((relationType: VlmRelationTypeOption) => relationType.name).join(" + ") || stringOrNull(relationTypeName)) : null,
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

function matchRelationTypes(relationTypeIds: unknown, relationTypeId: unknown, relationTypeName: unknown, relationTypes: VlmRelationTypeOption[]): VlmRelationTypeOption[] {
  if (Array.isArray(relationTypeIds)) {
    const matched = relationTypeIds
      .map((value: unknown): VlmRelationTypeOption | null => typeof value === "string" ? (relationTypes.find((relationType: VlmRelationTypeOption) => relationType.id === value) ?? null) : null)
      .filter((relationType: VlmRelationTypeOption | null): relationType is VlmRelationTypeOption => relationType !== null);
    return relationTypes.filter((relationType: VlmRelationTypeOption) => matched.some((matchedType: VlmRelationTypeOption) => matchedType.id === relationType.id));
  }
  const matched = matchRelationType(relationTypeId, relationTypeName, relationTypes);
  return matched === null ? [] : [matched];
}

function matchRelationType(relationTypeId: unknown, relationTypeName: unknown, relationTypes: VlmRelationTypeOption[]): VlmRelationTypeOption | null {
  if (typeof relationTypeId === "string") {
    const byId = relationTypes.find((relationType: VlmRelationTypeOption) => relationType.id === relationTypeId);
    if (byId !== undefined) return byId;
  }
  if (typeof relationTypeName !== "string") return null;
  const relationTypeNameLower = relationTypeName.toLowerCase();
  return relationTypes.find((relationType: VlmRelationTypeOption) => relationType.name.toLowerCase() === relationTypeNameLower) ?? null;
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
