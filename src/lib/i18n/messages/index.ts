import { en } from "./en";
import { ja } from "./ja";
import type { Locale } from "../locales";

export type MessageKey = keyof typeof ja;
export type MessageBundle = Record<MessageKey, string>;

export const messagesByLocale: Record<Locale, MessageBundle> = {
  ja,
  en
};
