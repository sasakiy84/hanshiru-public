import type { LocaleCode } from "$lib/types/domain";

export type Locale = LocaleCode;

export const supportedLocales: readonly Locale[] = ["ja", "en"];

export function isLocale(value: string | null | undefined): value is Locale {
  return value === "ja" || value === "en";
}
