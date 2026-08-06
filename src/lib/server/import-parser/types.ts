import type { ParserType } from "$lib/types/domain";

export type ImportParserInput = {
  parserType: ParserType;
  documentFolder: string;
  pageFileName: string;
  imageUrl: string;
  payload: unknown;
};
