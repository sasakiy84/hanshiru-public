<!-- 注釈エディタのズーム、保存、状態表示を担う下部ツールバー。 -->
<script lang="ts">
  import type { MessageBundle } from "$lib/i18n/messages";

  let {
    scale,
    dirty,
    editable,
    notice,
    messages,
    onZoomOut,
    onZoomIn,
    onFit,
    onReset,
    canUndo,
    canRedo,
    showSave,
    onUndo,
    onRedo,
    onSave,
  }: {
    scale: number;
    dirty: boolean;
    editable: boolean;
    notice: string | null;
    messages: MessageBundle;
    onZoomOut: () => void;
    onZoomIn: () => void;
    onFit: () => void;
    onReset: () => void;
    canUndo: boolean;
    canRedo: boolean;
    showSave: boolean;
    onUndo: () => void;
    onRedo: () => void;
    onSave: () => void;
  } = $props();
</script>

<div class="toolbar" aria-label={messages.annotationToolbar}>
  <button type="button" onclick={onZoomOut}>-</button>
  <span>{Math.round(scale * 100)}%</span>
  <button type="button" onclick={onZoomIn}>+</button>
  <button type="button" onclick={onFit}>Fit</button>
  <button type="button" onclick={onReset}>100%</button>
  <button type="button" disabled={!canUndo || !editable} aria-keyshortcuts="Control+Z Meta+Z" onclick={onUndo}>{messages.undo}</button>
  <button type="button" disabled={!canRedo || !editable} aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y" onclick={onRedo}>{messages.redo}</button>
  {#if showSave}
    <button
      type="button"
      class="primary"
      disabled={!dirty || !editable}
      onclick={onSave}>{messages.save}</button
    >
  {/if}
  {#if notice}<span role="status" aria-live="polite">{notice}</span>{/if}
</div>

<style>
  .toolbar {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    padding: 10px;
    border-top: 1px solid #d8dee8;
    background: #ffffff;
  }
  @media (max-width: 720px) {
    .toolbar {
      gap: 6px;
      padding: 8px;
    }
  }
</style>
