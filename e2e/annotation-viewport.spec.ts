import type { Locator } from "@playwright/test";
import { basePath } from "../src/lib/server/base-path.js";
import { expect, test } from "./fixtures/playwright-test";
import { documentTestData } from "./fixtures/document";
import {
  openDocumentAnnotationPage,
  openDocumentTaskPage,
  zoomValueForFitControl,
} from "./utils/annotation-board";

async function expectEntireImageInViewport(stage: Locator): Promise<void> {
  await expect(async () => {
    const bounds = await stage.evaluate((element) => {
      const image = element.getBoundingClientRect();
      const viewport = element.parentElement?.getBoundingClientRect();
      if (viewport === undefined) throw new Error("Image viewport is missing.");
      return {
        left: image.left - viewport.left,
        top: image.top - viewport.top,
        right: Math.min(viewport.right, window.innerWidth) - image.right,
        bottom: Math.min(viewport.bottom, window.innerHeight) - image.bottom,
      };
    });
    for (const remainingSpace of Object.values(bounds))
      expect(remainingSpace).toBeGreaterThanOrEqual(-1);
    // 縦横比を保ちつつ、幅か高さの制限まで画像を広げる。
    expect(Math.min(bounds.left, bounds.top)).toBeGreaterThanOrEqual(7);
    expect(Math.min(bounds.left, bounds.top)).toBeLessThanOrEqual(9);
  }).toPass();
}

for (const viewport of [
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
]) {
  test(`初期表示とFitで画像全体とツールバーが画面内に収まる (${viewport.width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await openDocumentTaskPage({
      browserPage: page,
      documentTitle: documentTestData.title,
    });
    const stage = await openDocumentAnnotationPage({
      browserPage: page,
      pageFileName: documentTestData.pageFileNames[0],
    });

    await expectEntireImageInViewport(stage);
    const toolbar = page
      .getByRole("button", { name: "Fit", exact: true })
      .locator("..");
    await expect(toolbar).toBeInViewport({ ratio: 1 });
    const initialZoom = await zoomValueForFitControl(page).textContent();
    expect(Number.parseInt(initialZoom ?? "", 10)).toBeLessThan(40);

    // 拡大操作の後もFitで初期表示へ戻せる。
    await page.getByRole("button", { name: "100%", exact: true }).click();
    await expect(zoomValueForFitControl(page)).toHaveText("100%");
    await page.getByRole("button", { name: "Fit", exact: true }).click();
    await expectEntireImageInViewport(stage);
    await expect(
      page.getByRole("button", { name: "保存", exact: true }),
    ).toBeDisabled();

    await page.getByRole("button", { name: "次", exact: true }).click();
    await expect(stage).toHaveAccessibleName(
      `${documentTestData.folderName}/${documentTestData.pageFileNames[1]}`,
    );
    await expect(stage).toHaveAttribute("aria-busy", "false");
    await expectEntireImageInViewport(stage);
  });

  test(`サイドバーを閉じると画像領域が広がり、キーボードで開き直せる (${viewport.width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await openDocumentTaskPage({
      browserPage: page,
      documentTitle: documentTestData.title,
    });
    const stage = await openDocumentAnnotationPage({
      browserPage: page,
      pageFileName: documentTestData.pageFileNames[0],
    });
    const sidebar = page.getByRole("complementary", { includeHidden: true });
    const originalViewport = await stage.evaluate((element) => {
      const bounds = element.parentElement!.getBoundingClientRect();
      return { width: bounds.width, height: bounds.height };
    });
    await page
      .getByRole("button", { name: "サイドバーを閉じる", exact: true })
      .click();
    await expect(sidebar).toBeHidden();
    const reopen = page.getByRole("button", {
      name: "サイドバーを開く",
      exact: true,
    });
    await expect(reopen).toHaveAttribute("aria-expanded", "false");
    await expect(reopen).toBeFocused();
    await expectEntireImageInViewport(stage);
    await expect
      .poll(async () =>
        stage.evaluate((element) => {
          const bounds = element.parentElement!.getBoundingClientRect();
          return innerWidth > 720 ? bounds.width : bounds.height;
        }),
      )
      .toBeGreaterThan(
        viewport.width > 720 ? originalViewport.width : originalViewport.height,
      );

    await reopen.press("Space");
    await expect(sidebar).toBeVisible();
    await expect(
      page.getByRole("button", { name: "サイドバーを閉じる", exact: true }),
    ).toHaveAttribute("aria-expanded", "true");
    await expectEntireImageInViewport(stage);

    // 手動ズーム中の開閉は倍率を変更せず、注釈の保存状態も変えない。
    await page.getByRole("button", { name: "100%", exact: true }).click();
    await page
      .getByRole("button", { name: "サイドバーを閉じる", exact: true })
      .click();
    await expect(zoomValueForFitControl(page)).toHaveText("100%");
    await expect(
      page.getByRole("button", { name: "保存", exact: true }),
    ).toBeDisabled();
    await page.reload();
    await expect(stage).toHaveAttribute("aria-busy", "false");
    await expect(sidebar).toBeHidden();
    await expectEntireImageInViewport(stage);
  });
}

test("文書のプレビューも初期表示で画像全体が画面内に収まる", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(
    `${basePath}/documents/${documentTestData.folderName}/${documentTestData.pageFileNames[0]}`,
  );
  const stage = page.getByRole("img", {
    name: `${documentTestData.folderName}/${documentTestData.pageFileNames[0]}`,
  });
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await expectEntireImageInViewport(stage);
  await expect(
    page.getByRole("button", { name: "Fit", exact: true }),
  ).toBeInViewport({ ratio: 1 });
});
