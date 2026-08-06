import type { ParserType } from "../../types/domain";

export type ImportParserInput = {
  parserType: ParserType;
  documentFolder: string;
  pageFileName: string;
  imageUrl: string;
  payload: unknown;
};
