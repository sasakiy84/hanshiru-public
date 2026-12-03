import { basePath } from "../src/lib/server/base-path.js";
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { expect, test } from "@playwright/test";
import {
  authenticationStatePath,
  authenticationUserTestData,
} from "./fixtures/authentication";

test("正しい認証情報でログインできる", async ({ page: browserPage }) => {
  // 明示的な label と関連付いた入力欄を、利用者が認識する名前で操作する。
  await browserPage.goto(`${basePath}/login`);
  await browserPage
    .getByLabel("ログイン ID")
    .fill(authenticationUserTestData.loginId);
  await browserPage
    .getByLabel("パスワード")
    .fill(process.env.PLAYWRIGHT_E2E_PASSWORD!);
  await browserPage.getByRole("button", { name: "ログイン" }).click();

  await expect(browserPage).toHaveURL(/\/tasks$/);
  await expect(
    browserPage.getByRole("heading", { name: "タスク一覧" }),
  ).toBeVisible();
  await expect(
    browserPage
      .getByRole("banner")
      .getByText(authenticationUserTestData.displayName, { exact: true }),
  ).toBeVisible();

  // 後続テストは認証情報を再入力せず、この保存済み browser state を利用する。
  await mkdir(dirname(authenticationStatePath), { recursive: true });
  await browserPage.context().storageState({ path: authenticationStatePath });
});
