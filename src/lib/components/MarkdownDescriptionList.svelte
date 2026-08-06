<!-- Markdown 説明ブロックを注釈エディタ内の同じ見た目で表示する。 -->
<script lang="ts">
  import type {
    SafeMarkdownBlock,
    SafeMarkdownInline,
  } from "$lib/markdown/safe-markdown";

  type DescriptionItem = {
    id: string;
    name: string;
    blocks: SafeMarkdownBlock[];
  };

  let {
    items,
    ariaLabel,
    openMarkdownLink,
  }: {
    items: DescriptionItem[];
    ariaLabel: string;
    openMarkdownLink: (href: string) => void;
  } = $props();
</script>

{#if items.length > 0}
  <section class="category-descriptions" aria-label={ariaLabel}>
    {#each items as item (item.id)}
      <article>
        <h3>{item.name}</h3>
        <div class="markdown-body">{@render markdownBlocks(item.blocks)}</div>
      </article>
    {/each}
  </section>
{/if}

{#snippet markdownBlocks(blocks: SafeMarkdownBlock[])}
  {#each blocks as block (block.id)}
    {#if block.kind === "heading"}
      {#if block.level === 3}
        <h3>{@render markdownInline(block.children)}</h3>
      {:else if block.level === 4}
        <h4>{@render markdownInline(block.children)}</h4>
      {:else}
        <h5>{@render markdownInline(block.children)}</h5>
      {/if}
    {:else if block.kind === "paragraph"}
      <p>{@render markdownInline(block.children)}</p>
    {:else}
      <ul>
        {#each block.items as item (item.id)}
          <li>{@render markdownInline(item.children)}</li>
        {/each}
      </ul>
    {/if}
  {/each}
{/snippet}

{#snippet markdownInline(tokens: SafeMarkdownInline[])}
  {#each tokens as token (token.id)}
    {#if token.kind === "text"}
      {token.text}
    {:else if token.kind === "code"}
      <code>{token.text}</code>
    {:else if token.kind === "link"}
      <button
        type="button"
        class="markdown-link"
        onclick={() => openMarkdownLink(token.href)}>{token.label}</button
      >
    {:else if token.kind === "strong"}
      <strong>{@render markdownInline(token.children)}</strong>
    {:else}
      <em>{@render markdownInline(token.children)}</em>
    {/if}
  {/each}
{/snippet}

<style>
  .category-descriptions {
    box-sizing: border-box;
    display: grid;
    min-width: 0;
    max-width: 100%;
    gap: 10px;
    margin-top: 14px;
    border-top: 1px solid #d8dee8;
    padding-top: 12px;
  }
  .category-descriptions article {
    display: grid;
    min-width: 0;
    gap: 4px;
  }
  .category-descriptions h3 {
    margin: 0;
    font-size: 0.95rem;
  }
  .category-descriptions .markdown-body {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .markdown-body :global(p) {
    margin: 0 0 8px;
  }
  .markdown-body :global(ul) {
    margin: 0 0 8px;
    padding-left: 18px;
  }
  .markdown-body :global(code) {
    border-radius: 4px;
    background: #edf2f7;
    padding: 1px 4px;
  }
  .markdown-link {
    display: inline;
    margin: 0;
    border: 0;
    background: transparent;
    padding: 0;
    color: #0f766e;
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
  }
</style>
