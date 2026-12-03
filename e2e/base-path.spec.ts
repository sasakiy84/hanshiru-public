import { authenticationUserTestData } from "./fixtures/authentication";
import { basePath } from "../src/lib/server/base-path.js";
import { expect, test } from "./fixtures/playwright-test";

test("狭い画面でも共通ヘッダーの言語とログアウト操作が見える", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${basePath}/tasks`);
  const banner = page.getByRole("banner");
  const language = banner.getByLabel("言語");
  await expect(language).toBeEnabled();
  await expect(language).toBeInViewport({ ratio: 1 });
  await expect(banner.getByRole("button", { name: "ログアウト", exact: true })).toBeInViewport({ ratio: 1 });
  await language.selectOption("en");
  await expect(page.getByRole("heading", { name: "Tasks", exact: true })).toBeVisible();
  await banner.getByLabel("Language").selectOption("ja");
  await expect(page.getByRole("heading", { name: "タスク一覧", exact: true })).toBeVisible();
});

// 言語変更とlogoutは通常のナビゲーションと異なり、共通ヘッダーのformからPOSTする。
test("言語を選ぶだけで切り替わり、ログアウトまで公開ベースパスを維持する", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  // ログアウトで他のtestが使う保存済みsessionを失効させないよう、新しいsessionで操作する。
  await page.context().clearCookies();
  await page.goto(`${basePath}/login`);
  await page
    .getByLabel("ログイン ID")
    .fill(authenticationUserTestData.loginId);
  await page
    .getByLabel("パスワード")
    .fill(process.env.PLAYWRIGHT_E2E_PASSWORD!);
  await page.getByRole("button", { name: "ログイン", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "タスク一覧" }),
  ).toBeVisible();
  const banner = page.getByRole("banner");
  // スクリプトの読み込み中は選択を止め、イベントを取りこぼさないことを確認する。
  const scriptsReady = Promise.withResolvers<void>();
  await page.route("**/*", async (route) => {
    if (route.request().resourceType() === "script")
      await scriptsReady.promise;
    await route.continue();
  });
  try {
    await page.goto(`${basePath}/tasks?review=retained&lang=ja`, {
      waitUntil: "commit",
    });
    await expect(banner.getByLabel("言語")).toBeDisabled();
  } finally {
    scriptsReady.resolve();
  }
  await expect(
    banner.getByRole("button", { name: "更新", exact: true }),
  ).toHaveCount(0);
  await banner.getByLabel("言語").selectOption("en");
  await expect(
    page.getByRole("heading", { name: "Tasks", exact: true }),
  ).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(banner.getByLabel("Language")).toHaveValue("en");
  await expect(
    banner.getByRole("button", { name: "Update", exact: true }),
  ).toHaveCount(0);
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === `${basePath}/tasks` &&
      url.searchParams.get("review") === "retained" &&
      !url.searchParams.has("lang"),
  );
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Tasks", exact: true }),
  ).toBeVisible();

  // 次のtestへ利用者のlocale変更を残さず、同じformから日本語へ戻す。
  await banner.getByLabel("Language").selectOption("ja");
  await expect(
    page.getByRole("heading", { name: "タスク一覧" }),
  ).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "ja");
  await banner
    .getByRole("button", { name: "ログアウト", exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(`${basePath}/login$`));
  await expect(
    page.getByRole("button", { name: "ログイン", exact: true }),
  ).toBeVisible();
  expect(
    (await page.context().cookies()).some(
      (cookie) => cookie.name === "hanshiru_session",
    ),
  ).toBe(false);

  await page.goto(`${basePath}/tasks`);
  await expect(page).toHaveURL(new RegExp(`${basePath}/login$`));
});
