<!-- 注釈エディタのズーム、保存、状態表示を担う下部ツールバー。 -->
<script lang="ts">
  import type { MessageBundle } from "$lib/i18n/messages";

  let {
    scale,
    dirty,
    editable,
    canSave,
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
    sidebarOpen,
    sidebarId,
    onToggleSidebar,
  }: {
    scale: number;
    dirty: boolean;
    editable: boolean;
    canSave: boolean;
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
    sidebarOpen: boolean;
    sidebarId: string;
    onToggleSidebar: () => void;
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
      disabled={!dirty || !canSave}
      onclick={onSave}>{messages.save}</button
    >
  {/if}
  {#if notice}<span role="status" aria-live="polite">{notice}</span>{/if}
  <button
    type="button"
    class="sidebar-toggle"
    aria-label={sidebarOpen ? messages.closeAnnotationSidebar : messages.openAnnotationSidebar}
    title={sidebarOpen ? messages.closeAnnotationSidebar : messages.openAnnotationSidebar}
    aria-expanded={sidebarOpen}
    aria-controls={sidebarId}
    onclick={onToggleSidebar}
  >
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M15 4v16" />
      <path d={sidebarOpen ? "m7 9 3 3-3 3" : "m10 9-3 3 3 3"} />
    </svg>
  </button>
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
  .sidebar-toggle {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    margin-inline-start: auto;
  }
  @media (max-width: 720px) {
    .toolbar {
      gap: 6px;
      padding: 8px;
    }
  }
</style>
