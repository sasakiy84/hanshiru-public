import { describe, expect, it } from "vitest";
import { parseSafeMarkdown, renderSafeMarkdown } from "../src/lib/markdown/safe-markdown";

describe("safe Markdown renderer", () => {
  it("renders the small supported Markdown subset", () => {
    expect(renderSafeMarkdown("# Title\n\nUse **bold**, *em*, `code`, and [docs](https://example.test/docs).\n\n- first\n- second")).toBe('<h3>Title</h3>\n<p>Use <strong>bold</strong>, <em>em</em>, <code>code</code>, and <a href="https://example.test/docs" rel="nofollow noreferrer">docs</a>.</p>\n<ul><li>first</li><li>second</li></ul>');
  });

  it("sanitizes unsafe links before UI rendering", () => {
    const blocks = parseSafeMarkdown("[bad](javascript:alert) [ok](https://example.test)");

    expect(blocks[0]).toMatchObject({
      kind: "paragraph",
      children: [
        { kind: "text", text: "bad " },
        { kind: "link", href: "https://example.test", label: "ok" }
      ]
    });
  });

  it("escapes raw HTML and drops unsafe link URLs", () => {
    const html = renderSafeMarkdown("<script>alert(1)</script> [bad](javascript:alert(1)) [ok](/docs) <img src=x onerror=alert(1)>");

    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("href=\"javascript:");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(html).toContain('<a href="/docs" rel="nofollow noreferrer">ok</a>');
  });
});
