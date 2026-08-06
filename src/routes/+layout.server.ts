import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = async ({ locals, url }) => {
  return {
    currentUser: locals.currentUser,
    locale: locals.locale,
    messages: locals.messages,
    returnTo: `${url.pathname}${url.search}`
  };
};
