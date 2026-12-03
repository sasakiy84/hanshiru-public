import { describe, expect, it } from "vitest";
import { resolveDocumentPreviewSelection } from "../src/lib/annotation/preview-selection";
import type { AdminPreviewOption } from "../src/lib/types/domain";

describe("document preview selection", () => {
  it("follows the same task when the page ID changes and resolves a page selection to its task", () => {
    const options: AdminPreviewOption[] = [
      { kind: "task_page_state", label: "Other", taskId: "other", taskPageId: "other-page", workflowStatus: "reviewed", savedAt: "2026-01-01" },
      { kind: "task_page_state", label: "GT", taskId: "gt", taskPageId: "page-2", workflowStatus: "reviewed", savedAt: "2026-01-01" },
    ];
    expect(resolveDocumentPreviewSelection("task:gt", options)).toEqual({ target: "task-page:page-2", preference: "task:gt" });
    expect(resolveDocumentPreviewSelection("task-page:page-2", options)).toEqual({ target: "task-page:page-2", preference: "task:gt" });
    expect(resolveDocumentPreviewSelection("task:unavailable", options)).toEqual({ target: "", preference: "task:unavailable" });
  });

  it("preserves a missing source across gaps while keeping image-only and invalid choices empty", () => {
    const options: AdminPreviewOption[] = [{ kind: "import_candidate", label: "Model", importSourceId: "model" }];
    expect(resolveDocumentPreviewSelection("import-source:model", [])).toEqual({ target: "", preference: "import-source:model" });
    expect(resolveDocumentPreviewSelection("import-source:model", options)).toEqual({ target: "import-source:model", preference: "import-source:model" });
    expect(resolveDocumentPreviewSelection("", options)).toEqual({ target: "", preference: "" });
    expect(resolveDocumentPreviewSelection("invalid", options)).toEqual({ target: "", preference: "" });
  });
});
