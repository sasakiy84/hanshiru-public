// Markdown link は UI 上でボタンとして開くため、相対 URL と http/https/mailto だけを許可する。
export function sanitizeMarkdownHref(href: string): string | null {
  // 空文字と危険な scheme を拒否し、UI から開いてよい Markdown link だけを返す。
  const trimmed = href.trim();
  if (trimmed === "") return null;
  if (trimmed.startsWith("/") || trimmed.startsWith("#") || trimmed.startsWith("./") || trimmed.startsWith("../")) return trimmed;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:" || parsed.protocol === "mailto:" ? trimmed : null;
  } catch {
    return null;
  }
}
