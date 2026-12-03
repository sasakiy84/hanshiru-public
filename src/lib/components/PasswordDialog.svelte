<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { resolve } from "$app/paths";
  import { isRecord } from "$lib/annotation/annotation-payload";
  import {
    parseIssuedPassword,
    type IssuedPassword,
  } from "$lib/password-issuance";
  import type { MessageBundle } from "$lib/i18n/messages";

  let {
    target,
    initialCredential = null,
    isSelf,
    messages: m,
    onclose,
  }: {
    target: { userId: string; loginId: string };
    initialCredential?: IssuedPassword | null;
    isSelf: boolean;
    messages: MessageBundle;
    onclose: () => void;
  } = $props();
  let credential = $state<IssuedPassword | null>(
    untrack(() => initialCredential),
  );
  let requestState = $state<"idle" | "loading" | "success" | "error">(
    untrack(() => (initialCredential === null ? "idle" : "success")),
  );
  let message = $state("");
  let copyState = $state<"idle" | "loading" | "success" | "error">("idle");
  let dialog: HTMLDialogElement;
  let closeButton: HTMLButtonElement;
  let passwordInput = $state<HTMLInputElement>();

  onMount(() => {
    dialog.showModal();
    closeButton.focus();
  });

  async function regenerate(): Promise<void> {
    if (requestState === "loading") return;
    requestState = "loading";
    message = "";
    try {
      const response = await fetch(
        resolve("/api/users/[userId]/password", { userId: target.userId }),
        {
          method: "POST",
          cache: "no-store",
          signal: AbortSignal.timeout(30_000),
        },
      );
      const payload: unknown = await response.json();
      const issued = response.ok ? parseIssuedPassword(payload) : null;
      if (
        issued === null ||
        issued.userId !== target.userId ||
        issued.loginId !== target.loginId
      ) {
        requestState = "error";
        message =
          isRecord(payload) &&
          isRecord(payload.error) &&
          typeof payload.error.reason === "string"
            ? payload.error.reason
            : m.passwordGenerationFailed;
        return;
      }
      credential = issued;
      requestState = "success";
      await tick();
      passwordInput?.focus();
      passwordInput?.select();
    } catch {
      requestState = "error";
      message = m.passwordGenerationFailed;
    }
  }
  async function copyPassword(): Promise<void> {
    if (credential === null || copyState === "loading") return;
    copyState = "loading";
    try {
      await navigator.clipboard.writeText(credential.password);
      copyState = "success";
    } catch {
      copyState = "error";
      passwordInput?.focus();
      passwordInput?.select();
    }
  }
</script>

<svelte:window onpagehide={onclose} />
<dialog
  bind:this={dialog}
  aria-labelledby="password-dialog-title"
  aria-busy={requestState === "loading"}
  oncancel={(event) => {
    if (requestState === "loading") event.preventDefault();
  }}
  {onclose}
>
  <h2 id="password-dialog-title">
    {credential === null ? m.regeneratePassword : m.newPassword}
  </h2>
  <p class="identity">{target.loginId}</p>
  {#if credential === null}
    <p>
      {isSelf
        ? m.passwordRegenerationConfirmSelf
        : m.passwordRegenerationConfirmAdmin}
    </p>
  {:else}
    <div class="password-value">
      <input
        bind:this={passwordInput}
        type="text"
        value={credential.password}
        readonly
        autocomplete="off"
        spellcheck="false"
        aria-label={m.newPassword}
      />
      <button
        type="button"
        onclick={copyPassword}
        disabled={copyState === "loading"}>{m.copyPassword}</button
      >
    </div>
    <p class="one-time">{m.passwordShownOnce}</p>
  {/if}
  <p role="status" aria-live="polite" class="feedback">
    {message ||
      (copyState === "success"
        ? m.passwordCopied
        : copyState === "error"
          ? m.passwordCopyFailed
          : "")}
  </p>
  <footer>
    <button
      bind:this={closeButton}
      type="button"
      disabled={requestState === "loading"}
      onclick={() => dialog.close()}
      >{credential === null ? m.cancel : m.close}</button
    >
    {#if credential === null}
      <button
        type="button"
        class="primary"
        disabled={requestState === "loading"}
        onclick={regenerate}
        >{requestState === "loading"
          ? m.generatingPassword
          : m.regeneratePassword}</button
      >
    {/if}
  </footer>
</dialog>

<style>
  dialog {
    box-sizing: border-box;
    width: min(460px, calc(100dvw - 32px));
    max-height: calc(100dvh - 32px);
    overflow: auto;
    padding: 24px;
    border: 1px solid #d7dee8;
    border-radius: 10px;
    color: #17202a;
  }
  dialog::backdrop {
    background: rgba(15, 23, 42, 0.45);
  }
  h2 {
    margin: 0 0 8px;
    font-size: 1.2rem;
  }
  .identity {
    margin: 0 0 16px;
    overflow-wrap: anywhere;
    font-weight: 650;
  }
  .password-value {
    display: grid;
    gap: 8px;
  }
  .password-value input {
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    padding: 10px;
    border: 1px solid #aab4c2;
    border-radius: 6px;
    font-family: monospace;
  }
  .password-value button {
    justify-self: start;
  }
  .one-time {
    color: #64748b;
    font-size: 0.85rem;
  }
  .feedback {
    margin: 0;
  }
  .feedback:empty {
    display: none;
  }
  footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 20px;
  }
</style>
