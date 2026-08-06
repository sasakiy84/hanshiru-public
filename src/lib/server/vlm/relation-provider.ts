// VLM relation 判定 provider の境界を定義する。
import type { VlmRelationJudgeInput, VlmRelationJudgeResult } from "$lib/types/domain";

export interface VlmRelationProvider {
  judgeRelation(input: VlmRelationJudgeInput): Promise<VlmRelationJudgeResult>;
}

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
