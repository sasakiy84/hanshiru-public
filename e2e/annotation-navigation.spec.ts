import { expect, test } from "./fixtures/playwright-test";
import { documentTestData } from "./fixtures/document";
import { boxButtonById, expectBoxGeometry, openDocumentAnnotationPage, openDocumentTaskPage, stageClientPoint } from "./utils/annotation-board";

test("beforeunload確認は未変更時には出ず変更後の再読み込みとcloseで出る", async ({
  page: browserPage,
}) => {
  await openDocumentTaskPage({
    browserPage,
    documentTitle: documentTestData.title,
  });
  const stage = await openDocumentAnnotationPage({
    browserPage,
    pageFileName: documentTestData.pageFileNames[2],
  });
  const saveButton = browserPage.getByRole("button", { name: "保存", exact: true });
  const beforeUnloadDialogs: string[] = [];
  browserPage.on("dialog", async (dialog) => {
    beforeUnloadDialogs.push(dialog.type());
    await dialog.accept();
  });

  // 未変更の画面は標準確認なしで再読み込みできる。
  await expect(saveButton).toBeDisabled();
  await browserPage.reload();
  await expect(stage).toHaveAttribute("aria-busy", "false");
  expect(beforeUnloadDialogs).toEqual([]);

  // dirtyにした画面の再読み込みではbeforeunload確認が発生し、承認後に変更が破棄される。
  const center = await stageClientPoint({
    stage,
    point: { x: 0.5, y: 0.5 },
  });
  await browserPage.mouse.dblclick(center.x, center.y);
  await expect(saveButton).toBeEnabled();
  await browserPage.reload();
  await expect(stage).toHaveAttribute("aria-busy", "false");
  expect(beforeUnloadDialogs).toEqual(["beforeunload"]);
  await expect(saveButton).toBeDisabled();

  // 再びdirtyにしてpageをcloseした場合も、同じ標準確認が発生してから閉じる。
  const reopenedCenter = await stageClientPoint({
    stage,
    point: { x: 0.5, y: 0.5 },
  });
  await browserPage.mouse.dblclick(reopenedCenter.x, reopenedCenter.y);
  await expect(saveButton).toBeEnabled();
  const closeEventPromise = browserPage.waitForEvent("close");
  await browserPage.close({ runBeforeUnload: true });
  await closeEventPromise;
  expect(beforeUnloadDialogs).toEqual(["beforeunload", "beforeunload"]);
  expect(browserPage.isClosed()).toBe(true);
});

test("未保存遷移をキャンセルすると編集とfocusを維持する", async ({
  page: browserPage,
}) => {
  await openDocumentTaskPage({
    browserPage,
    documentTitle: documentTestData.title,
  });
  const stage = await openDocumentAnnotationPage({
    browserPage,
    pageFileName: documentTestData.pageFileNames[2],
  });
  const boxList = browserPage.getByRole("list", { name: "矩形" });
  const saveButton = browserPage.getByRole("button", { name: "保存", exact: true });
  const taskListLink = browserPage.getByRole("link", {
    name: "タスク一覧",
    exact: true,
  });
  const annotationUrl = browserPage.url();

  // 空ページへ矩形を作り、タスク一覧への遷移を未保存確認の対象にする。
  const center = await stageClientPoint({
    stage,
    point: { x: 0.5, y: 0.5 },
  });
  await browserPage.mouse.dblclick(center.x, center.y);
  const createdBox = boxList.getByRole("button");
  await expect(createdBox).toHaveCount(1);
  await expect(saveButton).toBeEnabled();
  await taskListLink.click();

  const dirtyDialog = browserPage.getByRole("dialog").filter({
    has: browserPage.getByRole("heading", {
      name: "未保存の編集があります",
    }),
  });
  await expect(dirtyDialog).toBeVisible();
  await expect(
    dirtyDialog.getByRole("button", { name: "保存して続行" }),
  ).toBeVisible();
  await expect(
    dirtyDialog.getByRole("button", { name: "破棄して続行" }),
  ).toBeVisible();

  // キャンセルすると遷移せず、dialogを開いたlinkへfocusが戻り、編集もdirtyのまま残る。
  await dirtyDialog.getByRole("button", { name: "キャンセル" }).click();
  await expect(dirtyDialog).not.toBeVisible();
  await expect(browserPage).toHaveURL(annotationUrl);
  await expect(taskListLink).toBeFocused();
  await expect(createdBox).toHaveCount(1);
  await expectBoxGeometry({
    box: createdBox,
    expected: {
      widthPercent: 16,
      heightPercent: 8,
      x1: 0.42,
      y1: 0.46,
      x2: 0.58,
      y2: 0.54,
    },
  });
  await expect(saveButton).toBeEnabled();
});

test("未保存変更を破棄して次ページへ移動すると元ページへ戻しても復元しない", async ({
  page: browserPage,
}) => {
  await openDocumentTaskPage({
    browserPage,
    documentTitle: documentTestData.title,
  });
  const stage = await openDocumentAnnotationPage({
    browserPage,
    pageFileName: documentTestData.pageFileNames[2],
  });
  const boxList = browserPage.getByRole("list", { name: "矩形" });
  const saveButton = browserPage.getByRole("button", { name: "保存", exact: true });
  const originalUrl = browserPage.url();
  const standardDialogs: string[] = [];
  browserPage.on("dialog", async (dialog) => {
    standardDialogs.push(dialog.type());
    await dialog.accept();
  });

  // 空ページへ矩形を作り、次ページshortcutで未保存確認を開く。
  const center = await stageClientPoint({
    stage,
    point: { x: 0.5, y: 0.5 },
  });
  await browserPage.mouse.dblclick(center.x, center.y);
  await expect(boxList.getByRole("button")).toHaveCount(1);
  await expect(saveButton).toBeEnabled();
  await browserPage.keyboard.press("Control+ArrowRight");

  const dirtyDialog = browserPage.getByRole("dialog").filter({
    has: browserPage.getByRole("heading", {
      name: "未保存の編集があります",
    }),
  });
  await expect(dirtyDialog).toBeVisible();

  // 破棄を選ぶと追加の標準確認なしで次ページへ進む。
  await dirtyDialog.getByRole("button", { name: "破棄して続行" }).click();
  await expect(
    browserPage.getByText(documentTestData.pageFileNames[3], { exact: true }),
  ).toBeVisible();
  await expect(stage).toHaveAttribute("aria-busy", "false");
  expect(browserPage.url()).not.toBe(originalUrl);
  expect(standardDialogs).toEqual([]);

  // 保存せずに元ページへ戻ると、破棄した矩形はserverから復元されない。
  await browserPage.keyboard.press("Control+ArrowLeft");
  await expect(browserPage).toHaveURL(originalUrl);
  await expect(
    browserPage.getByText(documentTestData.pageFileNames[2], { exact: true }),
  ).toBeVisible();
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await expect(boxList.getByRole("button")).toHaveCount(0);
  await expect(saveButton).toBeDisabled();
});

test("未保存変更を保存して次ページへ移動すると元ページで復元できる", async ({
  page: browserPage,
}) => {
  await openDocumentTaskPage({
    browserPage,
    documentTitle: documentTestData.title,
  });
  const stage = await openDocumentAnnotationPage({
    browserPage,
    pageFileName: documentTestData.pageFileNames[2],
  });
  const boxList = browserPage.getByRole("list", { name: "矩形" });
  const saveButton = browserPage.getByRole("button", { name: "保存", exact: true });
  const originalUrl = browserPage.url();

  // 空ページへ矩形を作り、次ページshortcutで未保存確認を開く。
  const center = await stageClientPoint({
    stage,
    point: { x: 0.5, y: 0.5 },
  });
  await browserPage.mouse.dblclick(center.x, center.y);
  await expect(boxList.getByRole("button")).toHaveCount(1);
  await expect(saveButton).toBeEnabled();
  await browserPage.keyboard.press("Control+ArrowRight");

  const dirtyDialog = browserPage.getByRole("dialog").filter({
    has: browserPage.getByRole("heading", {
      name: "未保存の編集があります",
    }),
  });
  await expect(dirtyDialog).toBeVisible();

  // 保存成功後だけ次ページへ進み、初回のページ状態が保存される。
  const saveResponsePromise = browserPage.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname.endsWith("/annotations"),
  );
  await dirtyDialog.getByRole("button", { name: "保存して続行" }).click();
  const saveResponse = await saveResponsePromise;
  expect(saveResponse.status()).toBe(200);
  expect(await saveResponse.json()).toMatchObject({
    unchanged: false,
    stateVersion: expect.any(Number),
  });
  await expect(
    browserPage.getByText(documentTestData.pageFileNames[3], { exact: true }),
  ).toBeVisible();
  await expect(stage).toHaveAttribute("aria-busy", "false");
  expect(browserPage.url()).not.toBe(originalUrl);

  // 元ページへ戻ると、遷移前に保存した矩形がserverから復元される。
  await browserPage.keyboard.press("Control+ArrowLeft");
  await expect(browserPage).toHaveURL(originalUrl);
  await expect(stage).toHaveAttribute("aria-busy", "false");
  const restoredBox = boxList.getByRole("button");
  await expect(restoredBox).toHaveCount(1);
  await expectBoxGeometry({
    box: restoredBox,
    expected: {
      widthPercent: 16,
      heightPercent: 8,
      x1: 0.42,
      y1: 0.46,
      x2: 0.58,
      y2: 0.54,
    },
  });
  await expect(saveButton).toBeDisabled();
});

test("遷移前の保存に失敗すると現在ページで編集を維持する", async ({
  page: browserPage,
}) => {
  // 遷移前のannotation保存だけをserver errorへ差し替える。
  await browserPage.route(
    "**/api/tasks/*/pages/*/annotations",
    async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "temporary_failure",
            reason: "Temporary save failure before navigation.",
          },
        }),
      });
    },
  );

  await openDocumentTaskPage({
    browserPage,
    documentTitle: documentTestData.title,
  });
  const stage = await openDocumentAnnotationPage({
    browserPage,
    pageFileName: documentTestData.pageFileNames[2],
  });
  const boxList = browserPage.getByRole("list", { name: "矩形" });
  const saveButton = browserPage.getByRole("button", { name: "保存", exact: true });
  const originalUrl = browserPage.url();

  const center = await stageClientPoint({
    stage,
    point: { x: 0.5, y: 0.5 },
  });
  await browserPage.mouse.dblclick(center.x, center.y);
  const createdBox = boxList.getByRole("button");
  await expect(createdBox).toHaveCount(1);
  await expect(saveButton).toBeEnabled();
  await browserPage.keyboard.press("Control+ArrowRight");

  const dirtyDialog = browserPage.getByRole("dialog").filter({
    has: browserPage.getByRole("heading", {
      name: "未保存の編集があります",
    }),
  });
  await expect(dirtyDialog).toBeVisible();

  // 保存失敗時はdialogを閉じて遷移を中止し、利用者へlive statusで通知する。
  const failedResponsePromise = browserPage.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname.endsWith("/annotations"),
  );
  await dirtyDialog.getByRole("button", { name: "保存して続行" }).click();
  const failedResponse = await failedResponsePromise;
  expect(failedResponse.status()).toBe(500);
  await expect(dirtyDialog).not.toBeVisible();
  await expect(
    browserPage
      .getByRole("status")
      .filter({ hasText: "保存できなかったため、移動を中止しました。" }),
  ).toBeVisible();

  // URLと未保存矩形を維持し、同じ画面から再試行できるdirty状態を残す。
  await expect(browserPage).toHaveURL(originalUrl);
  await expect(
    browserPage.getByText(documentTestData.pageFileNames[2], { exact: true }),
  ).toBeVisible();
  await expect(createdBox).toHaveCount(1);
  await expectBoxGeometry({
    box: createdBox,
    expected: {
      widthPercent: 16,
      heightPercent: 8,
      x1: 0.42,
      y1: 0.46,
      x2: 0.58,
      y2: 0.54,
    },
  });
  await expect(saveButton).toBeEnabled();
});

test("最終保存ページへ移動でき、未保存確認と保存後の移動先を更新する", async ({ page }) => {
  await openDocumentTaskPage({ browserPage: page, documentTitle: documentTestData.title });
  const stage = await openDocumentAnnotationPage({ browserPage: page, pageFileName: "001.png" });
  const latestSaved = page.getByRole("button", { name: "最終保存", exact: true });
  const next = page.getByRole("button", { name: "次", exact: true });
  const save = page.getByRole("button", { name: "保存", exact: true });

  // 前のページを保存し直しても、保存済みの2ページ目が移動先のままになる。
  await boxButtonById({ browserPage: page, boxId: "box-title" }).click();
  await page.getByRole("textbox", { name: "テキスト", exact: true }).fill("Earlier page saved again");
  await save.click();
  await expect(page.getByText("保存しました。", { exact: true })).toBeVisible();
  await expect(latestSaved).toBeEnabled();

  // 保存済みの2ページ目へ戻り、現在のページでは同じ移動を繰り返さない。
  await latestSaved.click();
  await expect(page).toHaveTitle(`ページ 2 - ${documentTestData.title} - Hanshiru`);
  await expect(latestSaved).toBeDisabled();
  await next.click();
  await expect(page).toHaveTitle(`ページ 3 - ${documentTestData.title} - Hanshiru`);
  await expect(stage).toHaveAttribute("aria-busy", "false");

  // 未保存の矩形を残して移動しようとすると、確認をキャンセルして編集を続けられる。
  const center = await stageClientPoint({ stage, point: { x: 0.5, y: 0.5 } });
  await page.mouse.dblclick(center.x, center.y);
  await expect(save).toBeEnabled();
  await latestSaved.click();
  const dialog = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "未保存の編集があります" }) });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "キャンセル", exact: true }).click();
  await expect(latestSaved).toBeFocused();
  await expect(page).toHaveTitle(`ページ 3 - ${documentTestData.title} - Hanshiru`);
  await expect(save).toBeEnabled();

  // 保存直後から現在ページを最終保存として扱い、別ページから戻ると保存した矩形が見える。
  await save.click();
  await expect(save).toBeDisabled();
  await expect(latestSaved).toBeDisabled();
  await next.click();
  await expect(page).toHaveTitle(`ページ 4 - ${documentTestData.title} - Hanshiru`);
  await latestSaved.click();
  await expect(page).toHaveTitle(`ページ 3 - ${documentTestData.title} - Hanshiru`);
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await expect(page.getByRole("list", { name: "矩形" }).getByRole("listitem")).toHaveCount(1);
});

test("前後ページshortcutでqueryを維持し端ページでは移動しない", async ({
  page: browserPage,
}) => {
  await openDocumentTaskPage({
    browserPage,
    documentTitle: documentTestData.title,
  });
  const stage = await openDocumentAnnotationPage({
    browserPage,
    pageFileName: documentTestData.pageFileNames[0],
  });

  // import previewのqueryを付けた先頭ページを、前後移動の起点にする。
  const importSourceId = "playwright-carried-import-source";
  const firstPageUrl = new URL(browserPage.url());
  firstPageUrl.searchParams.set("importSourceId", importSourceId);
  firstPageUrl.searchParams.set("previewImport", "1");
  await browserPage.goto(firstPageUrl.href);
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await expect(
    browserPage.getByText(documentTestData.pageFileNames[0], { exact: true }),
  ).toBeVisible();
  let annotationDataRequestCount = 0;
  browserPage.on("request", (request) => {
    const pathname = new URL(request.url()).pathname;
    if (
      request.method() === "GET" &&
      pathname.includes("/annotate/") &&
      pathname.endsWith("/__data.json")
    ) {
      annotationDataRequestCount += 1;
    }
  });
  const passNavigationSchedulingPoint = async (): Promise<void> => {
    await browserPage.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
  };

  // 先頭では前shortcutを押してもdata requestが始まらず、URLと表示ページが変わらない。
  const firstPageUrlWithQuery = browserPage.url();
  const firstPageRequestCount = annotationDataRequestCount;
  await browserPage.keyboard.press("Control+ArrowLeft");
  await passNavigationSchedulingPoint();
  expect(annotationDataRequestCount).toBe(firstPageRequestCount);
  await expect(browserPage).toHaveURL(firstPageUrlWithQuery);
  await expect(
    browserPage.getByText(documentTestData.pageFileNames[0], { exact: true }),
  ).toBeVisible();

  // 次shortcutで各ページを進み、import sourceとpreview queryが引き継がれる。
  for (const pageFileName of documentTestData.pageFileNames.slice(1)) {
    const requestCountBeforeNavigation = annotationDataRequestCount;
    await browserPage.keyboard.press("Control+ArrowRight");
    await expect(
      browserPage.getByText(pageFileName, { exact: true }),
    ).toBeVisible();
    await expect(stage).toHaveAttribute("aria-busy", "false");
    const currentUrl = new URL(browserPage.url());
    expect(annotationDataRequestCount).toBeGreaterThan(
      requestCountBeforeNavigation,
    );
    expect(currentUrl.searchParams.get("importSourceId")).toBe(importSourceId);
    expect(currentUrl.searchParams.get("previewImport")).toBe("1");
  }

  // 末尾では次shortcutがdata requestなしのno-opになり、前shortcutではqueryを維持して戻れる。
  const lastPageUrl = browserPage.url();
  const lastPageRequestCount = annotationDataRequestCount;
  await browserPage.keyboard.press("Control+ArrowRight");
  await passNavigationSchedulingPoint();
  expect(annotationDataRequestCount).toBe(lastPageRequestCount);
  await expect(browserPage).toHaveURL(lastPageUrl);
  await browserPage.keyboard.press("Control+ArrowLeft");
  await expect(
    browserPage.getByText(documentTestData.pageFileNames[2], { exact: true }),
  ).toBeVisible();
  await expect(stage).toHaveAttribute("aria-busy", "false");
  const previousPageUrl = new URL(browserPage.url());
  expect(previousPageUrl.searchParams.get("importSourceId")).toBe(
    importSourceId,
  );
  expect(previousPageUrl.searchParams.get("previewImport")).toBe("1");

  await browserPage.getByRole("button", { name: "最終保存", exact: true }).click();
  await expect(browserPage).toHaveTitle(`ページ 2 - ${documentTestData.title} - Hanshiru`);
  const latestSavedUrl = new URL(browserPage.url());
  expect(latestSavedUrl.searchParams.get("importSourceId")).toBe(importSourceId);
  expect(latestSavedUrl.searchParams.get("previewImport")).toBe("1");
});
