import type { SafeMarkdownBlock, SafeMarkdownInline, SafeMarkdownListItem } from "./safe-markdown";

export function renderSafeMarkdownBlocks(blocks: SafeMarkdownBlock[]): string {
  return blocks.map(renderBlock).join("\n");
}

function renderBlock(block: SafeMarkdownBlock): string {
  // safe token tree の block 種別ごとに、許可済み HTML タグだけを生成する。
  if (block.kind === "heading") return `<h${block.level}>${renderInlineTokens(block.children)}</h${block.level}>`;
  if (block.kind === "paragraph") return `<p>${renderInlineTokens(block.children)}</p>`;
  return `<ul>${block.items.map((item: SafeMarkdownListItem) => `<li>${renderInlineTokens(item.children)}</li>`).join("")}</ul>`;
}

function renderInlineTokens(tokens: SafeMarkdownInline[]): string {
  return tokens.map(renderInlineToken).join("");
}

function renderInlineToken(token: SafeMarkdownInline): string {
  // inline token を escape 済み HTML に変換する。link は sanitizer 済み href だけが渡る前提にする。
  if (token.kind === "text") return escapeHtml(token.text);
  if (token.kind === "code") return `<code>${escapeHtml(token.text)}</code>`;
  if (token.kind === "link") return `<a href="${escapeAttribute(token.href)}" rel="nofollow noreferrer">${escapeHtml(token.label)}</a>`;
  if (token.kind === "strong") return `<strong>${renderInlineTokens(token.children)}</strong>`;
  return `<em>${renderInlineTokens(token.children)}</em>`;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function escapeAttribute(value: string): string {
  return escapeHtml(value).replace(/`/g, "&#96;");
}
