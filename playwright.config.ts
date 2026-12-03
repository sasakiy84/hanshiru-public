import { basePath } from "./src/lib/server/base-path.js";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";
import { authenticationStatePath } from "./e2e/fixtures/authentication";

const port = 4187;
const baseURL = `http://127.0.0.1:${port}`;
const repositoryRoot = dirname(fileURLToPath(import.meta.url));
const playwrightDatasetRoot = resolve(repositoryRoot, "e2e/static/images");
const playwrightDatabasePath = resolve(
  repositoryRoot,
  "data/playwright.sqlite",
);
// 破棄可能な Playwright 専用 DB だけで使うパスワード
// Playwright の UI mode で認証を安定させるために、ランダムなパスワードではなく固定値を使う
const e2ePassword = "hanshiru-e2e-only-do-not-reuse";
process.env.DATABASE_URL = playwrightDatabasePath;
process.env.PLAYWRIGHT_E2E_PASSWORD = e2ePassword;
process.env.HANSHIRU_IMAGE_ROOT = playwrightDatasetRoot;

export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  // 今後テストが増えても、同じ SQLite DB を共有する間は直列実行を維持する。
  workers: 1,
  expect: { timeout: 10_000 },
  use: {
    baseURL,
    browserName: "chromium",
    headless: true,
    locale: "ja-JP",
    screenshot: "only-on-failure",
    // 認証済み session cookie を failure artifact に残さない。
    trace: "off",
  },
  projects: [
    {
      name: "database",
      testMatch: "database.setup.ts",
    },
    {
      name: "authentication",
      testMatch: "authentication.setup.ts",
      dependencies: ["database"],
      use: { screenshot: "off", trace: "off", video: "off" },
    },
    {
      name: "chromium",
      testIgnore: /\.setup\.ts$/,
      dependencies: ["authentication"],
      use: { storageState: authenticationStatePath },
    },
  ],
  webServer: {
    command: `bun --bun vite dev --host 127.0.0.1 --port ${port}`,
    cwd: repositoryRoot,
    env: {
      DATABASE_URL: playwrightDatabasePath,
      HANSHIRU_IMAGE_ROOT: playwrightDatasetRoot,
      HANSHIRU_BASE_PATH: basePath,
      PLAYWRIGHT_E2E: "1",
      PLAYWRIGHT_E2E_PASSWORD: e2ePassword,
    },
    url: `${baseURL}${basePath}/login`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
