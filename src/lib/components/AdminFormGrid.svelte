<!-- 管理画面の作成、更新フォームで使う 2 カラムのフォーム枠。 -->
<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    action,
    submitLabel,
    children,
  }: { action: string; submitLabel: string; children: Snippet } = $props();
</script>

<form method="post" {action} class="admin-form-grid">
  {@render children()}
  <button class="primary" type="submit">{submitLabel}</button>
</form>

<style>
  .admin-form-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
    margin-bottom: 18px;
  }
  .admin-form-grid :global(.wide) {
    grid-column: 1/-1;
  }
  .admin-form-grid > :global(button) {
    justify-self: start;
    align-self: end;
  }
  @media (max-width: 860px) {
    .admin-form-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
