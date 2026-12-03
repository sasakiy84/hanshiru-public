import { basePath } from "../src/lib/server/base-path.js";
import { expect, test } from "./fixtures/playwright-test";
import { annotationBoxesTestData, savedAnnotationsTestData } from "./fixtures/annotations";
import { authenticationUserTestData } from "./fixtures/authentication";
import { documentTestData } from "./fixtures/document";
import type { AnnotationBox } from "../src/lib/types/domain";
import { boxButtonById, boxButtonByText, expectBoxGeometry, annotationPageIds, openDocumentAnnotationPage, openDocumentTaskPage, stageClientPoint } from "./utils/annotation-board";
import { getDatabase } from "../src/lib/server/db";
import { retrieveTaskEditorState } from "../src/lib/server/repositories/task-state";
import { readCurrentPageDocument } from "./utils/annotation-state";

test("選択した矩形のテキストを改行ごと編集・保存し、空にすると削除できる", async ({
  page,
}) => {
  await openDocumentTaskPage({
    browserPage: page,
    documentTitle: documentTestData.title,
  });
  const stage = await openDocumentAnnotationPage({
    browserPage: page,
    pageFileName: documentTestData.pageFileNames[0],
  });
  const { taskId, taskPageId } = await annotationPageIds(page);
  const before = readCurrentPageDocument(taskId, taskPageId);
  const text = page.getByRole("textbox", { name: "テキスト", exact: true });
  const title = boxButtonById({ browserPage: page, boxId: "box-title" });
  const left = boxButtonById({ browserPage: page, boxId: "box-left" });
  const save = page.getByRole("button", { name: "保存", exact: true });
  const editedText = "水に溶ける物質\n  電流が流れる。\n";

  await expect(text).toHaveCount(0);
  await title.click();
  await expect(text).toHaveValue("Fixture title");
  const textBounds = await text.boundingBox();
  const sourceBounds = await page
    .getByRole("combobox", { name: "ロード元", exact: true })
    .boundingBox();
  if (textBounds === null || sourceBounds === null)
    throw new Error("Sidebar controls are unavailable.");
  expect(textBounds.y + textBounds.height).toBeLessThan(sourceBounds.y);
  await text.fill(editedText);
  await expect(save).toBeEnabled();
  await left.click();
  await expect(text).toHaveValue("Left column");
  await title.click();
  await expect(text).toHaveValue(editedText);
  await left.click({ modifiers: ["Shift"] });
  await expect(text).toHaveCount(0);

  await page.getByRole("button", { name: "元に戻す", exact: true }).click();
  await title.click();
  await expect(text).toHaveValue("Fixture title");
  await expect(save).toBeDisabled();
  await page.getByRole("button", { name: "やり直す", exact: true }).click();
  await title.click();
  await expect(text).toHaveValue(editedText);
  await save.click();
  await expect(save).toBeDisabled();

  const saved = readCurrentPageDocument(taskId, taskPageId);
  expect(saved.boxes).toEqual(
    before.boxes.map((box) =>
      box.boxId === "box-title" ? { ...box, text: editedText } : box,
    ),
  );
  expect(new Map(saved.groups.map((group) => [group.groupId, group]))).toEqual(
    new Map(before.groups.map((group) => [group.groupId, group])),
  );
  expect(saved.relations).toEqual(before.relations);
  await page.reload();
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await title.click();
  await expect(text).toHaveValue(editedText);

  await text.fill("");
  const responsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname.endsWith("/annotations"),
  );
  await text.press("Control+s");
  expect((await responsePromise).status()).toBe(200);
  await expect(save).toBeDisabled();
  expect(
    readCurrentPageDocument(taskId, taskPageId).boxes.find(
      (box) => box.boxId === "box-title",
    )?.text,
  ).toBeNull();
  await page.reload();
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await title.click();
  await expect(text).toHaveValue("");
});

test("寸法が不正なページでも実画像に合わせて矩形を作成・保存でき、再読み込み後も復元される", async ({
  page: browserPage,
}) => {
  // 保存されている寸法が誤っていても、実画像の縦横比で編集できる。
  getDatabase().query("UPDATE document_pages SET width = 300, height = 300 WHERE file_name = ?").run(documentTestData.pageFileNames[2]);
  await openDocumentTaskPage({
    browserPage,
    documentTitle: documentTestData.title,
  });
  const stage = await openDocumentAnnotationPage({
    browserPage,
    pageFileName: documentTestData.pageFileNames[2],
  });
  await expect.poll(async () => {
    const bounds = await stage.boundingBox();
    return bounds === null ? 0 : bounds.width / bounds.height;
  }).toBeCloseTo(documentTestData.imageWidth / documentTestData.imageHeight, 4);
  const boxList = browserPage.getByRole("list", { name: "矩形" });
  const saveButton = browserPage.getByRole("button", { name: "保存", exact: true });
  const center = await stageClientPoint({
    stage,
    point: { x: 0.5, y: 0.5 },
  });
  await browserPage.mouse.dblclick(center.x, center.y);
  const createdBox = boxList.getByRole("button");
  await expect(createdBox).toHaveCount(1);
  await expect(createdBox).toHaveAttribute("aria-pressed", "true");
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

  // 保存APIの成功と画面通知を確認し、保存後はdirty状態が解消されることを確認する。
  const saveResponsePromise = browserPage.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname.endsWith("/annotations"),
  );
  await saveButton.click();
  const saveResponse = await saveResponsePromise;
  expect(saveResponse.status()).toBe(200);
  const saveResult: unknown = await saveResponse.json();
  expect(saveResult).toMatchObject({
    unchanged: false,
    stateVersion: expect.any(Number),
  });
  expect(getDatabase().query("SELECT width, height FROM document_pages WHERE file_name = ?").get(documentTestData.pageFileNames[2])).toEqual({ width: documentTestData.imageWidth, height: documentTestData.imageHeight });
  await expect(
    browserPage.getByRole("status").filter({ hasText: "保存しました。" }),
  ).toBeVisible();
  await expect(saveButton).toBeDisabled();

  // serverからページを読み直して矩形が復元され、taskの保存済みページ数も増えることを確認する。
  await browserPage.reload();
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

  await browserPage.goto(`${basePath}/tasks`);
  const taskRow = browserPage
    .getByRole("row")
    .filter({ hasText: documentTestData.title });
  await expect(taskRow).toContainText(
    `${savedAnnotationsTestData.length + 1} / ${documentTestData.pageFileNames.length}`,
  );
});

test("既存矩形があるページで矩形を作成・移動して保存できる", async ({
  page: browserPage,
}) => {
  // 4矩形を保存済みのページへ新しい矩形を追加する。
  await openDocumentTaskPage({
    browserPage,
    documentTitle: documentTestData.title,
  });
  const stage = await openDocumentAnnotationPage({
    browserPage,
    pageFileName: documentTestData.pageFileNames[1],
  });
  const boxList = browserPage.getByRole("list", { name: "矩形" });
  const saveButton = browserPage.getByRole("button", { name: "保存", exact: true });
  const center = await stageClientPoint({
    stage,
    point: { x: 0.5, y: 0.5 },
  });
  await browserPage.mouse.dblclick(center.x, center.y);
  await expect(boxList.getByRole("listitem")).toHaveCount(
    annotationBoxesTestData.length + 1,
  );
  const createdBox = boxList
    .getByRole("button")
    .and(browserPage.locator('[aria-pressed="true"]'));
  const createdBoxId = await createdBox.getAttribute("data-box-id");
  if (createdBoxId === null) {
    throw new Error("Created box does not expose its logical ID.");
  }

  // 作成した矩形をキーボードで移動し、変更後のページ状態をまとめて保存する。
  await browserPage.keyboard.press("Shift+ArrowRight");
  await browserPage.keyboard.press("Shift+ArrowDown");
  await expectBoxGeometry({
    box: createdBox,
    expected: {
      widthPercent: 16,
      heightPercent: 8,
      x1: 0.428,
      y1: 0.466,
      x2: 0.588,
      y2: 0.546,
    },
  });

  // 既存のページ状態へ作成と移動を加え、次のstateVersionとして保存する。
  const saveResponsePromise = browserPage.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname.endsWith("/annotations"),
  );
  await saveButton.click();
  const saveResponse = await saveResponsePromise;
  expect(saveResponse.status()).toBe(200);
  const saveResult: unknown = await saveResponse.json();
  expect(saveResult).toMatchObject({
    unchanged: false,
    stateVersion: expect.any(Number),
  });
  await expect(
    browserPage.getByRole("status").filter({ hasText: "保存しました。" }),
  ).toBeVisible();
  await expect(saveButton).toBeDisabled();

  // 再読み込み後も、追加して移動した矩形が復元される。
  await browserPage.reload();
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await expect(boxList.getByRole("listitem")).toHaveCount(
    annotationBoxesTestData.length + 1,
  );
  await expectBoxGeometry({
    box: boxButtonById({ browserPage, boxId: createdBoxId }),
    expected: {
      widthPercent: 16,
      heightPercent: 8,
      x1: 0.428,
      y1: 0.466,
      x2: 0.588,
      y2: 0.546,
    },
  });
});

test("ほかの保存と競合しても未保存の矩形編集を維持する", async ({
  page: browserPage,
}) => {
  // stateVersion 1を表示したままtitle矩形をローカルで移動し、未保存状態にする。
  await openDocumentTaskPage({
    browserPage,
    documentTitle: documentTestData.title,
  });
  await openDocumentAnnotationPage({
    browserPage,
    pageFileName: documentTestData.pageFileNames[1],
  });
  const titleBox = boxButtonByText({
    browserPage,
    text: "Fixture title",
  });
  const saveButton = browserPage.getByRole("button", { name: "保存", exact: true });
  await titleBox.click();
  await browserPage.keyboard.press("Shift+ArrowRight");
  await expectBoxGeometry({
    box: titleBox,
    expected: {
      widthPercent: 80,
      heightPercent: 10,
      x1: 0.108,
      y1: 0.075,
      x2: 0.908,
      y2: 0.175,
    },
  });
  await expect(saveButton).toBeEnabled();

  // 同じbase stateを使う別requestを先に保存し、server側だけcurrent stateを進める。
  const annotationUrl = new URL(browserPage.url());
  const { taskId, taskPageId } = await annotationPageIds(browserPage);
  const concurrentlySavedBoxes: AnnotationBox[] = annotationBoxesTestData.map(
    (box) =>
      box.boxId === "box-title"
        ? { ...box, xyxyNormalized: [0.1, 0.085, 0.9, 0.185] }
        : box,
  );
  const serverStateBeforeConcurrentSave = retrieveTaskEditorState(
    taskId,
    taskPageId,
    authenticationUserTestData,
    getDatabase(),
  );
  const concurrentResponse = await browserPage
    .context()
    .request.post(
      `${annotationUrl.origin}${basePath}/api/tasks/${taskId}/pages/${taskPageId}/annotations`,
      {
        headers: { origin: annotationUrl.origin },
        data: {
          contractVersion: 2,
          baseStateVersion: serverStateBeforeConcurrentSave.stateVersion,
          baseScopeFingerprint: serverStateBeforeConcurrentSave.scopeFingerprint,
          boxes: concurrentlySavedBoxes,
          groups: serverStateBeforeConcurrentSave.page.groups,
          relations: serverStateBeforeConcurrentSave.relations,
        },
      },
    );
  expect(concurrentResponse.status()).toBe(200);
  await expect(concurrentResponse.json()).resolves.toMatchObject({
    unchanged: false,
    stateVersion: expect.any(Number),
  });

  // 古いbase stateの画面保存は競合し、利用者の編集を確認用に残す。
  const conflictResponsePromise = browserPage.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname.endsWith("/annotations"),
  );
  await saveButton.click();
  const conflictResponse = await conflictResponsePromise;
  expect(conflictResponse.status()).toBe(409);
  const conflictDialog = browserPage.getByRole("dialog", {
    name: "保存内容が競合しました",
  });
  await expect(conflictDialog).toContainText(
    "ほかの保存が先に反映されています。再読み込みしてください。",
  );
  await expectBoxGeometry({
    box: titleBox,
    expected: {
      widthPercent: 80,
      heightPercent: 10,
      x1: 0.108,
      y1: 0.075,
      x2: 0.908,
      y2: 0.175,
    },
  });
  await expect(conflictDialog).toContainText(
    "この状態のまま上書き保存はできません。",
  );
  await conflictDialog.getByRole("button", { name: "編集内容を保持" }).click();
  await expect(conflictDialog).not.toBeVisible();
  await expect(browserPage.getByRole("button", { name: "元に戻す" })).toBeEnabled();
  await expect(saveButton).toBeDisabled();
});

test("保存に失敗しても矩形編集を維持して再試行できる", async ({
  page: browserPage,
}) => {
  // 最初の保存だけ一時的なserver errorへ差し替え、2回目は実際の保存APIへ通す。
  let saveAttempt = 0;
  await browserPage.route(
    "**/api/tasks/*/pages/*/annotations",
    async (route) => {
      if (route.request().method() !== "POST") {
        return route.continue();
      }
      saveAttempt += 1;
      if (saveAttempt !== 1) return route.continue();
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "temporary_failure",
            reason: "Temporary save failure.",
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
  const center = await stageClientPoint({
    stage,
    point: { x: 0.5, y: 0.5 },
  });
  await browserPage.mouse.dblclick(center.x, center.y);
  const createdBox = boxList.getByRole("button");
  await expect(createdBox).toHaveCount(1);
  await expect(saveButton).toBeEnabled();

  // 失敗後も利用者の矩形とdirty状態が残り、同じ画面から再保存できる。
  const failedResponsePromise = browserPage.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname.endsWith("/annotations"),
  );
  await saveButton.click();
  const failedResponse = await failedResponsePromise;
  expect(failedResponse.status()).toBe(500);
  await expect(
    browserPage.getByText("保存に失敗しました。", { exact: true }),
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

  // 再試行は実APIで成功し、保存済み状態とserverからの復元まで到達する。
  const savedResponsePromise = browserPage.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname.endsWith("/annotations"),
  );
  await saveButton.click();
  const savedResponse = await savedResponsePromise;
  expect(savedResponse.status()).toBe(200);
  await expect(
    browserPage.getByRole("status").filter({ hasText: "保存しました。" }),
  ).toBeVisible();
  await expect(saveButton).toBeDisabled();

  await browserPage.reload();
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
});

test("保存を連続操作してもcurrent stateを重複更新しない", async ({
  page: browserPage,
}) => {
  // 最初の保存requestをroute境界で数えて保留し、応答前にもう一度保存操作できる状態を作る。
  let releaseFirstSave: () => void = () => {};
  const firstSaveCanContinue = new Promise<void>((resolve) => {
    releaseFirstSave = resolve;
  });
  let saveRequestCount = 0;
  await browserPage.route(
    "**/api/tasks/*/pages/*/annotations",
    async (route) => {
      if (route.request().method() !== "POST") {
        return route.continue();
      }
      saveRequestCount += 1;
      // 最初のPOSTだけ応答前で止める。2回目以降は実APIへ流し、多重送信ならcountで検知する。
      if (saveRequestCount !== 1) return route.continue();
      await firstSaveCanContinue;
      await route.continue();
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
  const { taskId, taskPageId } = await annotationPageIds(browserPage);
  const stateVersionBeforeSave = retrieveTaskEditorState(
    taskId,
    taskPageId,
    authenticationUserTestData,
    getDatabase(),
  ).stateVersion;
  const saveButton = browserPage.getByRole("button", { name: "保存", exact: true });
  const center = await stageClientPoint({
    stage,
    point: { x: 0.5, y: 0.5 },
  });
  await browserPage.mouse.dblclick(center.x, center.y);
  await expect(saveButton).toBeEnabled();

  // 応答待ちの間に同じ保存を操作しても、進行中の1requestだけを利用する。
  const successfulResponsePromise = browserPage.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.status() === 200 &&
      new URL(response.url()).pathname.endsWith("/annotations"),
  );
  await saveButton.click();
  await expect(saveButton).toBeDisabled();
  await browserPage.keyboard.press("Control+s");
  releaseFirstSave();

  const successfulResponse = await successfulResponsePromise;
  const saveResult: unknown = await successfulResponse.json();
  expect(saveResult).toMatchObject({
    unchanged: false,
    stateVersion: expect.any(Number),
  });
  await expect(
    browserPage.getByRole("status").filter({ hasText: "保存しました。" }),
  ).toBeVisible();
  await expect(saveButton).toBeDisabled();
  expect(saveRequestCount).toBe(1);
  expect(
    retrieveTaskEditorState(
      taskId,
      taskPageId,
      authenticationUserTestData,
      getDatabase(),
    ).stateVersion,
  ).toBe(stateVersionBeforeSave + 1);
});

test("Ctrl+Sで変更を保存して再読み込み後も復元できる", async ({
  page: browserPage,
}) => {
  // 空ページに矩形を作り、keyboard shortcutで保存できるdirty状態にする。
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
  const annotationUrl = browserPage.url();
  const center = await stageClientPoint({
    stage,
    point: { x: 0.5, y: 0.5 },
  });
  await browserPage.mouse.dblclick(center.x, center.y);
  await expect(boxList.getByRole("button")).toHaveCount(1);
  await expect(saveButton).toBeEnabled();

  // appのcapture handlerより後でdefaultPreventedを観測し、ブラウザー標準保存を抑止していることを確認する。
  await browserPage.evaluate(() => {
    window.addEventListener(
      "keydown",
      (event) => {
        if (event.ctrlKey && event.key.toLowerCase() === "s") {
          document.documentElement.dataset.annotationSaveShortcutPrevented =
            String(event.defaultPrevented);
        }
      },
      { capture: true },
    );
  });
  const saveResponsePromise = browserPage.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname.endsWith("/annotations"),
  );
  await browserPage.keyboard.press("Control+s");
  const saveResponse = await saveResponsePromise;

  expect(saveResponse.status()).toBe(200);
  expect(await saveResponse.json()).toMatchObject({
    unchanged: false,
    stateVersion: expect.any(Number),
  });
  await expect(browserPage.locator("html")).toHaveAttribute(
    "data-annotation-save-shortcut-prevented",
    "true",
  );
  await expect(browserPage).toHaveURL(annotationUrl);
  await expect(
    browserPage.getByRole("status").filter({ hasText: "保存しました。" }),
  ).toBeVisible();
  await expect(saveButton).toBeDisabled();

  // serverから読み直して、shortcutで保存した矩形が永続化されたことを確認する。
  await browserPage.reload();
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await expect(boxList.getByRole("button")).toHaveCount(1);
  await expectBoxGeometry({
    box: boxList.getByRole("button"),
    expected: {
      widthPercent: 16,
      heightPercent: 8,
      x1: 0.42,
      y1: 0.46,
      x2: 0.58,
      y2: 0.54,
    },
  });
});
