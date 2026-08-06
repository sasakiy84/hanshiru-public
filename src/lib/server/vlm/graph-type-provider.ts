// VLM graph type 判定 provider の境界を定義する。
import type { VlmGraphTypeJudgeInput, VlmGraphTypeJudgeResult } from "$lib/types/domain";

export interface VlmGraphTypeProvider {
  judgeGraphType(input: VlmGraphTypeJudgeInput): Promise<VlmGraphTypeJudgeResult>;
}

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
