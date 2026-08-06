import { describe, expect, it } from "vitest";
import { auditPublicPaths, collectPublicRepositoryFiles, isPublicRepositoryPath } from "../scripts/public-repository-files";

const demoImagePath = "demo-data/dataset/images/文書1/001-002.jpeg";

describe("public repository file policy", () => {
  it.each([
    "src/routes/+page.svelte",
    "migrations/000001_initial.sql",
    "tests/geometry.test.ts",
    "e2e/static/images/playwright-fixture-book/001.png",
    ".prettierrc",
    "LICENSE",
    "README.md",
    "compose.yaml",
    "public-files.json",
    demoImagePath,
  ])("allows application, test, README, Compose, and demo files: %s", (path: string) => {
    expect(isPublicRepositoryPath(path)).toBe(true);
  });

  it.each([
    "AGENTS.md",
    ".agents/skills/sasakiy-chat/SKILL.md",
    "docs/index.md",
    "plans/p0018_public_repository_migration.md",
    "REVIEW.md",
    "layout-engine-playground/README.md",
    "data/demodata/annotations.tar.gz",
    "data/datasets/images/private/page.jpeg",
    "tests/azure-box-json-builder.test.ts",
    "tests/codex-sdk-iterative-annotate.test.ts",
    "文書1.pdf",
  ])("rejects private and unrelated files: %s", (path: string) => {
    expect(isPublicRepositoryPath(path)).toBe(false);
  });

  it("requires the single public document image", () => {
    expect(auditPublicPaths(["README.md"]))
      .toContain(`required public demo image is missing: ${demoImagePath}`);
  });

  it("rejects paths outside the allowlist during an audit", () => {
    expect(auditPublicPaths(["README.md", demoImagePath, "docs/index.md"]))
      .toContain("path is not public: docs/index.md");
  });

  it("accepts an allowlisted repository containing the public demo image", () => {
    expect(auditPublicPaths(["README.md", "src/routes/+page.svelte", demoImagePath]))
      .toEqual([]);
  });

  it("collects only the single document image from the current worktree", () => {
    const documentImages = collectPublicRepositoryFiles()
      .filter((path: string) => path.startsWith("demo-data/dataset/images/"));
    expect(documentImages).toEqual([demoImagePath]);
  });
});
