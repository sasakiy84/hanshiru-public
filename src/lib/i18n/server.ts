import { messagesByLocale } from "$lib/i18n/messages";
import { isLocale, type Locale } from "$lib/i18n/locales";
import type { CurrentUser } from "$lib/types/domain";

export const localeCookieName = "hanshiru_locale";

export function resolveLocale(request: Request, user: CurrentUser | null): Locale {
  // URL、cookie、Accept-Language の順に locale を決め、未対応値は fallback locale に戻す。
  const url = new URL(request.url);
  const queryLocale = url.searchParams.get("lang");
  if (isLocale(queryLocale)) {
    return queryLocale;
  }

  if (isLocale(user?.locale)) {
    return user.locale;
  }

  const cookieLocale = readCookie(request.headers.get("cookie"), localeCookieName);
  if (isLocale(cookieLocale)) {
    return cookieLocale;
  }

  const acceptLanguage = request.headers.get("accept-language") ?? "";
  for (const language of acceptLanguage.split(",")) {
    const locale = language.trim().slice(0, 2).toLowerCase();
    if (isLocale(locale)) {
      return locale;
    }
  }

  return "ja";
}

export function getMessages(locale: Locale): (typeof messagesByLocale)[Locale] {
  return messagesByLocale[locale];
}

function readCookie(cookieHeader: string | null, name: string): string | null {
  // Cookie header 文字列から指定名だけを decode して取り出す。壊れた値は cookie なしとして扱う。
  if (cookieHeader === null) {
    return null;
  }

  const prefix = `${name}=`;
  const pair = cookieHeader.split(";").map((value: string) => value.trim()).find((value: string) => value.startsWith(prefix));
  return pair === undefined ? null : decodeURIComponent(pair.slice(prefix.length));
}
