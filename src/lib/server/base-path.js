// SvelteKit の設定と CLI で同じ公開パスを使い、ビルド時には Vite が値を固定する。
export const basePath = readBasePath(process.env.HANSHIRU_BASE_PATH ?? "");

/**
 * @param {string} value
 * @returns {"" | `/${string}`}
 */
export function readBasePath(value) {
  if (value === "") return "";
  if (!/^\/[A-Za-z0-9._~-]+(?:\/[A-Za-z0-9._~-]+)*$/.test(value)
    || value.split("/").some((segment) => segment === "." || segment === "..")) {
    throw new Error("HANSHIRU_BASE_PATH must be empty or a URL path such as /hanshiru, without a trailing slash.");
  }
  return /** @type {`/${string}`} */ (value);
}
