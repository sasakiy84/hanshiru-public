import type { AdminPreviewOption } from "$lib/types/domain";

export function resolveDocumentPreviewSelection(
  preference: string,
  options: readonly AdminPreviewOption[],
): { target: string; preference: string } {
  for (const option of options) {
    if (option.kind === "import_candidate") {
      const target = `import-source:${option.importSourceId}`;
      if (preference === target) return { target, preference };
    } else {
      const target = `task-page:${option.taskPageId}`;
      const taskPreference = `task:${option.taskId}`;
      if (preference === target || preference === taskPreference) {
        return { target, preference: taskPreference };
      }
    }
  }
  // 対象のないページでも同じ表示元を覚えておき、次のページで再び選べれば復元する。
  return {
    target: "",
    preference: /^(?:task|import-source):.+$/.test(preference) ? preference : "",
  };
}
