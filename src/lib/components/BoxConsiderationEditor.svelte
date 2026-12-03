<script lang="ts">
  import { considerationMemoLimit } from "$lib/annotation/considerations";
  import { formatTimestampToMinute } from "$lib/date-time";
  import type { BoxConsideration } from "$lib/types/domain";
  import type { MessageBundle } from "$lib/i18n/messages";

  let { memo, consideration, messages, disabled, onChange }: {
    memo: string | null;
    consideration: BoxConsideration | null;
    messages: MessageBundle;
    disabled: boolean;
    onChange: (memo: string | null) => void;
  } = $props();
</script>

<section class="consideration-editor" aria-label={messages.considerations} aria-busy={disabled}>
  <button type="button" aria-pressed={memo !== null} {disabled} onclick={() => onChange(memo === null ? consideration?.memo ?? "" : null)}>
    {memo === null ? messages.registerConsideration : messages.removeConsideration}
  </button>
  {#if memo !== null}
    <label class="field">
      <span>{messages.considerationMemo}</span>
      <textarea rows="3" maxlength={considerationMemoLimit} value={memo} {disabled} oninput={(event) => onChange(event.currentTarget.value)}></textarea>
    </label>
    {#if consideration !== null}
      <small>{consideration.createdByDisplayName} · {formatTimestampToMinute(consideration.createdAt)}</small>
    {/if}
  {/if}
</section>

<style>
  .consideration-editor { display: grid; gap: 8px; min-width: 0; }
  .consideration-editor small { color: #64748b; overflow-wrap: anywhere; }
</style>
