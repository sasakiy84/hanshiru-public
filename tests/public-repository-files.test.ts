import { describe, expect, it } from "vitest";
import {
  auditPublicPaths,
  collectPublicRepositoryFiles,
  isPublicRepositoryPath,
} from "../scripts/public-repository-files";

const demoImagePaths = [
  "demo-data/dataset/images/文書1/001-002.jpeg",
  "demo-data/dataset/images/文書1/003-004.jpeg",
  "demo-data/dataset/images/文書1/005-006.jpeg",
];

const readmeAssetPaths = Array.from(
  { length: 8 },
  (_, index: number) => `readme-assets/screenshot-${index + 1}.png`,
);

describe("public repository file policy", () => {
  it.each([
    "src/routes/+page.svelte",
    "migrations/000001_initial.sql",
    "tests/geometry.test.ts",
    "e2e/static/images/playwright-fixture-book/001.png",
    ".prettierrc",
    "LICENSE",
    "README.md",
    "README.ja.md",
    "compose.yaml",
    "public-files.json",
    ...demoImagePaths,
    ...readmeAssetPaths,
  ])(
    "allows application, test, README, Compose, and demo files: %s",
    (path: string) => {
      expect(isPublicRepositoryPath(path)).toBe(true);
    },
  );

  it.each([
    "AGENTS.md",
    "README.private.md",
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

  it("requires all three public document images", () => {
    expect(auditPublicPaths(["README.md"])).toEqual(
      demoImagePaths.map(
        (path: string) => `required public demo image is missing: ${path}`,
      ),
    );
  });

  it("rejects paths outside the allowlist during an audit", () => {
    expect(
      auditPublicPaths(["README.md", ...demoImagePaths, "docs/index.md"]),
    ).toContain("path is not public: docs/index.md");
  });

  it("accepts an allowlisted repository containing the public demo images", () => {
    expect(
      auditPublicPaths([
        "README.md",
        "src/routes/+page.svelte",
        ...demoImagePaths,
      ]),
    ).toEqual([]);
  });

  it("collects only the three document images from the current worktree", () => {
    const documentImages = collectPublicRepositoryFiles().filter(
      (path: string) => path.startsWith("demo-data/dataset/images/"),
    );
    expect(documentImages).toEqual(demoImagePaths);
  });

  it("collects all README screenshots from the current worktree", () => {
    const readmeAssets = collectPublicRepositoryFiles().filter((path: string) =>
      path.startsWith("readme-assets/"),
    );
    expect(readmeAssets).toEqual(readmeAssetPaths);
  });
});
