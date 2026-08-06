// 完全な Markdown parser ではなく、説明文で使う見出し、段落、リスト、少数の inline 記法だけを安全な token tree に変換する。
import { sanitizeMarkdownHref } from "$lib/markdown/safe-href";
import { renderSafeMarkdownBlocks } from "$lib/markdown/safe-markdown-renderer";

export type SafeMarkdownInline =
  | { id: string; kind: "text"; text: string }
  | { id: string; kind: "code"; text: string }
  | { id: string; kind: "link"; href: string; label: string }
  | { id: string; kind: "strong"; children: SafeMarkdownInline[] }
  | { id: string; kind: "em"; children: SafeMarkdownInline[] };

export type SafeMarkdownListItem = { id: string; children: SafeMarkdownInline[] };

export type SafeMarkdownBlock =
  | { id: string; kind: "heading"; level: 3 | 4 | 5; children: SafeMarkdownInline[] }
  | { id: string; kind: "paragraph"; children: SafeMarkdownInline[] }
  | { id: string; kind: "list"; items: SafeMarkdownListItem[] };

export function parseSafeMarkdown(markdown: string): SafeMarkdownBlock[] {
  // 行単位で小さな Markdown subset を block に分け、段落や list の flush 順序を保つ。
  const normalized = markdown.replace(/\r\n?/g, "\n").trim();
  if (normalized === "") return [];

  const blocks: SafeMarkdownBlock[] = [];
  let nextBlockId = 0;
  let paragraphLines: string[] = [];
  let listItems: string[] = [];

  const flushParagraph = (): void => {
    // 空行や別 block に入る前に、溜めた行を1つの段落 block として確定する。
    if (paragraphLines.length === 0) return;
    blocks.push({ id: `block:${nextBlockId}`, kind: "paragraph", children: parseInline(paragraphLines.join(" "), `block:${nextBlockId}`) });
    nextBlockId += 1;
    paragraphLines = [];
  };
  const flushList = (): void => {
    // list が途切れた時点で、溜めた item を1つの list block として確定する。
    if (listItems.length === 0) return;
    blocks.push({ id: `block:${nextBlockId}`, kind: "list", items: listItems.map((item: string, index: number) => ({ id: `block:${nextBlockId}:item:${index}`, children: parseInline(item, `block:${nextBlockId}:item:${index}`) })) });
    nextBlockId += 1;
    listItems = [];
  };

  for (const line of normalized.split("\n")) {
    const trimmed = line.trim();
    if (trimmed === "") {
      flushParagraph();
      flushList();
      continue;
    }

    const heading = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (heading !== null && heading[1] !== undefined && heading[2] !== undefined) {
      flushParagraph();
      flushList();
      const level = (heading[1].length + 2) as 3 | 4 | 5;
      blocks.push({ id: `block:${nextBlockId}`, kind: "heading", level, children: parseInline(heading[2], `block:${nextBlockId}`) });
      nextBlockId += 1;
      continue;
    }

    const listItem = /^[-*]\s+(.+)$/.exec(trimmed);
    if (listItem !== null && listItem[1] !== undefined) {
      flushParagraph();
      listItems.push(listItem[1]);
      continue;
    }

    flushList();
    paragraphLines.push(trimmed);
  }

  flushParagraph();
  flushList();
  return blocks;
}

export function renderSafeMarkdown(markdown: string): string {
  return renderSafeMarkdownBlocks(parseSafeMarkdown(markdown));
}

function parseInline(raw: string, idPrefix: string): SafeMarkdownInline[] {
  // inline 記法を左から順に token 化し、未対応部分は text として残して安全側へ倒す。
  const tokens: SafeMarkdownInline[] = [];
  let nextTokenId = 0;
  const tokenId = (): string => `${idPrefix}:token:${nextTokenId++}`;
  let remaining = raw;

  while (remaining !== "") {
    const match = nextInlineMatch(remaining);
    if (match === null) {
      tokens.push({ id: tokenId(), kind: "text", text: remaining });
      break;
    }

    if (match.index > 0) tokens.push({ id: tokenId(), kind: "text", text: remaining.slice(0, match.index) });

    if (match.kind === "code") {
      tokens.push({ id: tokenId(), kind: "code", text: match.code });
    } else if (match.kind === "link") {
      const safeHref = sanitizeMarkdownHref(match.href);
      tokens.push(safeHref === null ? { id: tokenId(), kind: "text", text: match.label } : { id: tokenId(), kind: "link", href: safeHref, label: match.label });
    } else if (match.kind === "strong") {
      tokens.push({ id: tokenId(), kind: "strong", children: parseInline(match.text, tokenId()) });
    } else {
      tokens.push({ id: tokenId(), kind: "em", children: parseInline(match.text, tokenId()) });
    }

    remaining = remaining.slice(match.index + match.raw.length);
  }

  return mergeAdjacentText(tokens);
}

type InlineMatch =
  | { kind: "code"; index: number; raw: string; code: string }
  | { kind: "link"; index: number; raw: string; label: string; href: string }
  | { kind: "strong"; index: number; raw: string; text: string }
  | { kind: "em"; index: number; raw: string; text: string };

function nextInlineMatch(value: string): InlineMatch | null {
  const matches: InlineMatch[] = [];
  const code = /`([^`]+)`/.exec(value);
  if (code !== null && code.index >= 0 && code[0] !== undefined && code[1] !== undefined) matches.push({ kind: "code", index: code.index, raw: code[0], code: code[1] });

  const link = /\[([^\]\n]+)\]\(([^)\s]+)\)/.exec(value);
  if (link !== null && link.index >= 0 && link[0] !== undefined && link[1] !== undefined && link[2] !== undefined) matches.push({ kind: "link", index: link.index, raw: link[0], label: link[1], href: link[2] });

  const strong = /\*\*([^*]+)\*\*/.exec(value);
  if (strong !== null && strong.index >= 0 && strong[0] !== undefined && strong[1] !== undefined) matches.push({ kind: "strong", index: strong.index, raw: strong[0], text: strong[1] });

  const em = /\*([^*]+)\*/.exec(value);
  if (em !== null && em.index >= 0 && em[0] !== undefined && em[1] !== undefined) matches.push({ kind: "em", index: em.index, raw: em[0], text: em[1] });

  return matches.sort((left: InlineMatch, right: InlineMatch) => left.index - right.index || priority(left.kind) - priority(right.kind))[0] ?? null;
}

function priority(kind: InlineMatch["kind"]): number {
  // 同じ位置で複数の inline 記法が見つかったとき、code と link を優先して解釈する。
  if (kind === "code") return 0;
  if (kind === "link") return 1;
  if (kind === "strong") return 2;
  return 3;
}

function mergeAdjacentText(tokens: SafeMarkdownInline[]): SafeMarkdownInline[] {
  // parser の分岐で分かれた連続 text token をまとめ、renderer 側の扱いを単純にする。
  const merged: SafeMarkdownInline[] = [];
  for (const token of tokens) {
    const previous = merged[merged.length - 1];
    if (previous?.kind === "text" && token.kind === "text") {
      previous.text += token.text;
      continue;
    }
    merged.push(token);
  }
  return merged;
}
