<script lang="ts">
  import { resolve } from "$app/paths";
  import type { MessageBundle } from "$lib/i18n/messages";

  export type AdminNavItemId =
    | "users"
    | "categories"
    | "graphTypes"
    | "settings"
    | "importSources"
    | "tasks"
    | "activityLogs";

  let {
    messages,
    current,
  }: { messages: MessageBundle; current: AdminNavItemId } = $props();
</script>

<aside class="panel admin-nav" aria-label={messages.navAdmin}>
  <a
    class={["nav-link", { active: current === "users" }]}
    aria-current={current === "users" ? "page" : undefined}
    href={resolve("/admin/users")}>{messages.users}</a
  >
  <a
    class={["nav-link", { active: current === "categories" }]}
    aria-current={current === "categories" ? "page" : undefined}
    href={resolve("/admin/categories")}>{messages.categories}</a
  >
  <a
    class={["nav-link", { active: current === "graphTypes" }]}
    aria-current={current === "graphTypes" ? "page" : undefined}
    href={resolve("/admin/graph-types")}>{messages.graphTypes}</a
  >
  <a
    class={["nav-link", { active: current === "settings" }]}
    aria-current={current === "settings" ? "page" : undefined}
    href={resolve("/admin/settings")}>{messages.settings}</a
  >
  <a
    class={["nav-link", { active: current === "importSources" }]}
    aria-current={current === "importSources" ? "page" : undefined}
    href={resolve("/admin/import-sources")}>{messages.importSources}</a
  >
  <a
    class={["nav-link", { active: current === "tasks" }]}
    aria-current={current === "tasks" ? "page" : undefined}
    href={resolve("/admin/tasks")}>{messages.tasks}</a
  >
  <a
    class={["nav-link", { active: current === "activityLogs" }]}
    aria-current={current === "activityLogs" ? "page" : undefined}
    href={resolve("/admin/activity-logs")}>{messages.activityLogs}</a
  >
</aside>

<style>
  .admin-nav {
    display: grid;
    align-content: start;
    gap: 10px;
    padding: 16px;
  }
  .nav-link {
    border-radius: 6px;
    padding: 6px 8px;
    text-decoration: none;
  }
  .nav-link.active {
    background: #e7f5f3;
    color: #0f5f5a;
    font-weight: 650;
  }
</style>
