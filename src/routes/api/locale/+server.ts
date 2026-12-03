import { base, resolve } from "$app/paths";
import { redirect, type RequestHandler } from "@sveltejs/kit";
import { localeCookieName } from "$lib/i18n/server";
import { isLocale } from "$lib/i18n/locales";
import { readFormString } from "$lib/server/form-actions";
import { updateUserLocale } from "$lib/server/repositories";

const localeCookieLifetimeSeconds = 60 * 60 * 24 * 365;

export const POST: RequestHandler = async ({ request, cookies, locals }) => {
  const form = await request.formData();
  const locale = readFormString(form, "locale");
  if (!isLocale(locale)) {
    throw redirect(303, readSafeReturnPath(form, request.url));
  }

  if (locals.currentUser !== null) {
    updateUserLocale(locals.currentUser.id, locale);
  }
  cookies.set(localeCookieName, locale, {
    path: base || "/",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: localeCookieLifetimeSeconds
  });
  if (locals.currentUser !== null) {
    locals.activityEvent = { eventCode: "preference.locale.updated", actor: locals.currentUser };
  }

  throw redirect(303, readSafeReturnPath(form, request.url));
};

function readSafeReturnPath(form: FormData, requestUrl: string): string {
  // locale 変更後の戻り先は同一 site の相対 path だけ許可し、外部 redirect を防ぐ。
  const rawReturnTo = readFormString(form, "returnTo");
  const requestOrigin = new URL(requestUrl).origin;
  const fallback = resolve("/");
  const parsed = new URL(rawReturnTo === "" ? fallback : rawReturnTo, requestOrigin);
  if (parsed.origin !== requestOrigin
    || (base !== "" && parsed.pathname !== base && !parsed.pathname.startsWith(`${base}/`))) return fallback;
  parsed.searchParams.delete("lang");
  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}
