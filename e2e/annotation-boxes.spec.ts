import { basePath } from "../src/lib/server/base-path.js";
import { expect, test } from "./fixtures/playwright-test";
import { annotationBoxesTestData, annotationEdgesTestData, annotationGroupsTestData } from "./fixtures/annotations";
import { authenticationUserTestData } from "./fixtures/authentication";
import { categoryAliasTestData } from "./fixtures/category-aliases";
import { documentTestData } from "./fixtures/document";
import type { AnnotationSaveRequest } from "../src/lib/types/domain";
import { boxButtonById, boxButtonByText, dragOnStage, expectBoxGeometry, annotationPageIds, openDocumentAnnotationPage, openDocumentTaskPage, stageClientPoint, zoomValueForFitControl } from "./utils/annotation-board";
import { getDatabase } from "../src/lib/server/db";
import { projectSamePageRelations } from "../src/lib/annotation/relation-conversion";
import { updateUserProfile } from "../src/lib/server/repositories/users";
import { readCurrentPageDocument, canonicalBoxes } from "./utils/annotation-state";

test("空ページで矩形を作成して削除できる", async ({ page: browserPage }) => {
  // document fixtureの空ページを開き、矩形と未保存変更がない初期状態を確認する。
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
  await expect(boxList.getByRole("listitem")).toHaveCount(0);
  await expect(saveButton).toBeDisabled();

  // canvas中央のdouble clickで矩形を作り、選択状態・初期寸法・保存可能状態を確認する。
  const center = await stageClientPoint({
    stage,
    point: { x: 0.5, y: 0.5 },
  });
  await browserPage.mouse.dblclick(center.x, center.y);

  const createdBox = boxList.getByRole("button");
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

  // 選択中の矩形を削除し、初期状態と同じになれば保存対象がなくなることを確認する。
  await browserPage.keyboard.press("Delete");

  await expect(boxList.getByRole("listitem")).toHaveCount(0);
  await expect(saveButton).toBeDisabled();
});

test("選択した矩形をキーボードとポインターで移動できる", async ({
  page: browserPage,
}) => {
  // document fixtureの2ページ目を開き、移動対象のtitle矩形を単一選択する。
  await openDocumentTaskPage({
    browserPage,
    documentTitle: documentTestData.title,
  });
  const stage = await openDocumentAnnotationPage({
    browserPage,
    pageFileName: documentTestData.pageFileNames[1],
  });
  const titleBox = boxButtonByText({
    browserPage,
    text: "Fixture title",
  });
  await titleBox.click();
  await expect(titleBox).toHaveAttribute("aria-pressed", "true");

  // Shift付き矢印キーで矩形を移動し、表示座標が更新されることを確認する。
  await browserPage.keyboard.press("Shift+ArrowRight");
  await browserPage.keyboard.press("Shift+ArrowDown");
  await expectBoxGeometry({
    box: titleBox,
    expected: {
      widthPercent: 80,
      heightPercent: 10,
      x1: 0.108,
      y1: 0.081,
      x2: 0.908,
      y2: 0.181,
    },
  });

  // canvas上のdragでさらに移動し、正規化座標と寸法を確認する。
  await dragOnStage({
    browserPage,
    stage,
    from: { x: 0.508333, y: 0.13125 },
    to: { x: 0.558333, y: 0.18125 },
  });

  await expectBoxGeometry({
    box: titleBox,
    expected: {
      widthPercent: 80,
      heightPercent: 10,
      x1: 0.158,
      y1: 0.131,
      x2: 0.958,
      y2: 0.231,
    },
  });
});

test("コピーした矩形templateを次の矩形作成に利用する", async ({
  page: browserPage,
}) => {
  await openDocumentTaskPage({
    browserPage,
    documentTitle: documentTestData.title,
  });
  const stage = await openDocumentAnnotationPage({
    browserPage,
    pageFileName: documentTestData.pageFileNames[1],
  });
  const boxList = browserPage.getByRole("list", { name: "矩形" });
  const boxButtons = boxList.getByRole("button");
  const saveButton = browserPage.getByRole("button", { name: "保存", exact: true });
  const templateSource = boxButtonById({
    browserPage,
    boxId: annotationBoxesTestData[1].boxId,
  });

  // 単一選択した矩形をCtrl+Cしても、矩形追加やdirty化は行わない。
  await templateSource.click();
  await browserPage.keyboard.press("ControlOrMeta+c");
  await expect(boxButtons).toHaveCount(annotationBoxesTestData.length);
  await expect(saveButton).toBeDisabled();

  // 選択を解除してもcopy済みtemplateが残り、次の作成へ寸法とカテゴリだけを引き継ぐ。
  await browserPage.keyboard.press("Escape");
  await expect(templateSource).toHaveAttribute("aria-pressed", "false");
  const center = await stageClientPoint({
    stage,
    point: { x: 0.5, y: 0.5 },
  });
  await browserPage.mouse.dblclick(center.x, center.y);
  await expect(boxButtons).toHaveCount(annotationBoxesTestData.length + 1);
  const createdBox = boxButtons.and(
    browserPage.locator('[aria-pressed="true"]'),
  );
  await expectBoxGeometry({
    box: createdBox,
    expected: {
      widthPercent: 30,
      heightPercent: 47.5,
      x1: 0.35,
      y1: 0.2625,
      x2: 0.65,
      y2: 0.7375,
    },
  });
  await expect(createdBox.getByText("main_text", { exact: true })).toHaveCount(
    1,
  );
  await expect(saveButton).toBeEnabled();
});

test("矩形を右クリックしてカテゴリを変更し保存できる", async ({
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
  const titleBox = boxButtonById({
    browserPage,
    boxId: annotationBoxesTestData[0].boxId,
  });
  const { taskId, taskPageId } = await annotationPageIds(browserPage);

  // canvas上の矩形を右クリックし、カテゴリmenuからmarkだけを適用する。
  const titleCenter = await stageClientPoint({
    stage,
    point: { x: 0.5, y: 0.125 },
  });
  await browserPage.mouse.click(titleCenter.x, titleCenter.y, {
    button: "right",
  });
  const categoryMenu = browserPage.getByRole("menu");
  await expect(categoryMenu).toBeVisible();
  await expect
    .poll(() =>
      categoryMenu.evaluate(
        (element) => element.scrollHeight > element.clientHeight,
      ),
    )
    .toBe(true);
  const markCategoryButton = categoryMenu.getByRole("button", {
    name: "mark",
    exact: true,
  });
  const titleCategoryButton = categoryMenu.getByRole("button", {
    name: "title",
    exact: true,
  });
  await expect(titleCategoryButton).toHaveAttribute("aria-pressed", "true");
  await expect(titleCategoryButton.locator(".category-swatch")).toHaveCount(1);
  await expect(markCategoryButton).toHaveAttribute("aria-pressed", "false");
  await expect(markCategoryButton.locator(".category-swatch")).toHaveCount(0);
  await expect(markCategoryButton).toHaveCSS(
    "border-color",
    "rgb(170, 180, 194)",
  );
  await expect(markCategoryButton).toHaveCSS(
    "background-color",
    "rgb(255, 255, 255)",
  );
  await categoryMenu.evaluate((element) =>
    element.scrollTo({ top: element.scrollHeight }),
  );
  await expect
    .poll(() => categoryMenu.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(0);
  await markCategoryButton.scrollIntoViewIfNeeded();
  await markCategoryButton.click();
  await expect(categoryMenu).toHaveCount(0);
  await expect(titleBox.getByText("mark", { exact: true })).toHaveCount(1);

  // 適用後にmenuを開き直すと、markだけが選択中の色見本を持つ。
  await browserPage.mouse.click(titleCenter.x, titleCenter.y, {
    button: "right",
  });
  await expect(markCategoryButton).toHaveAttribute("aria-pressed", "true");
  await expect(markCategoryButton).toHaveCSS(
    "border-color",
    "rgba(153, 153, 51, 0.8)",
  );
  await expect(markCategoryButton).toHaveCSS(
    "background-color",
    "rgba(153, 153, 51, 0.1)",
  );
  await expect(markCategoryButton.locator(".category-swatch")).toHaveCSS(
    "background-color",
    "rgba(153, 153, 51, 0.8)",
  );
  await expect(titleCategoryButton).toHaveAttribute("aria-pressed", "false");
  await expect(titleCategoryButton.locator(".category-swatch")).toHaveCount(0);
  await browserPage.mouse.click(4, 4);
  await expect(categoryMenu).toHaveCount(0);
  const saveButton = browserPage.getByRole("button", { name: "保存", exact: true });
  await expect(saveButton).toBeEnabled();

  // dirtyなカテゴリ変更をcurrent stateへ保存する。
  const saveResponsePromise = browserPage.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname.endsWith("/annotations"),
  );
  await saveButton.click();
  const saveResponse = await saveResponsePromise;
  expect(saveResponse.status()).toBe(200);
  await expect(saveResponse.json()).resolves.toMatchObject({
    unchanged: false,
    stateVersion: expect.any(Number),
  });
  await expect(saveButton).toBeDisabled();

  // reload後も変更対象だけがmarkとして復元され、DB current stateも同じカテゴリ集合を持つ。
  await browserPage.reload();
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await expect(titleBox.getByText("mark", { exact: true })).toHaveCount(1);
  await expect(
    boxButtonById({
      browserPage,
      boxId: annotationBoxesTestData[1].boxId,
    }).getByText("main_text", { exact: true }),
  ).toHaveCount(1);
  const currentState = readCurrentPageDocument(taskId, taskPageId);
  const actualCategoryState = currentState.boxes
    .map((box) => ({
      boxId: box.boxId,
      categoryIds: [...box.categoryIds].sort(),
    }))
    .sort((left, right) => left.boxId.localeCompare(right.boxId));
  const expectedCategoryState = annotationBoxesTestData
    .map((box) => ({
      boxId: box.boxId,
      categoryIds:
        box.boxId === annotationBoxesTestData[0].boxId
          ? ["cat-mark"]
          : [...box.categoryIds].sort(),
    }))
    .sort((left, right) => left.boxId.localeCompare(right.boxId));
  expect(actualCategoryState).toEqual(expectedCategoryState);
});

test("Ctrl+Shiftでカテゴリを続けて付け外しし、矩形が非表示になっても保存できる", async ({ page: browserPage }) => {
  await openDocumentTaskPage({ browserPage, documentTitle: documentTestData.title });
  const stage = await openDocumentAnnotationPage({ browserPage, pageFileName: documentTestData.pageFileNames[0] });
  const { taskId, taskPageId } = await annotationPageIds(browserPage);
  const before = readCurrentPageDocument(taskId, taskPageId);
  const bounds = await stage.boundingBox();
  if (bounds === null) throw new Error("Annotation image is unavailable");
  const position = { x: bounds.width * 0.5, y: bounds.height * 0.125 };
  const titleBox = boxButtonById({ browserPage, boxId: "box-title" });

  // Ctrlだけでは単一カテゴリのメニューを開き、選択後に閉じる。
  await stage.click({ position, modifiers: ["Control"] });
  const singleMenu = browserPage.getByRole("menu", { name: "カテゴリ", exact: true });
  await singleMenu.getByRole("button", { name: "title", exact: true }).click();
  await expect(singleMenu).toHaveCount(0);
  await expect(titleBox).toContainText("title");

  const summary = browserPage.getByRole("region", { name: "カテゴリ要約" });
  await summary.getByRole("button", { name: "すべて解除", exact: true }).click();
  await summary.getByRole("button", { name: "title 1", exact: true }).click();
  await stage.click({ position, modifiers: ["Control", "Shift"] });
  const picker = browserPage.getByRole("group", { name: "カテゴリ", exact: true });
  const title = picker.getByRole("button", { name: "title", exact: true });
  const mark = picker.getByRole("button", { name: "mark", exact: true });
  const photo = picker.getByRole("button", { name: "photo", exact: true });
  await expect(picker.getByRole("checkbox")).toHaveCount(0);
  await expect(title).toHaveAttribute("aria-pressed", "true");
  const titleState = await titleBox.getAttribute("data-box-state");
  await mark.press("ArrowRight");
  await expect(titleBox).toHaveAttribute("data-box-state", titleState ?? "");
  await mark.press("Space");
  await expect(picker).toBeVisible();
  await title.press("Enter");
  await expect(titleBox).toHaveCount(0);
  await expect(picker).toBeVisible();
  await photo.click();
  await mark.click();
  await photo.click();
  await expect(picker.getByRole("button", { pressed: true })).toHaveCount(0);
  await title.click();
  await mark.click();
  await expect(titleBox).toContainText("複合");
  await expect(picker).toBeVisible();

  // 外側のクリックで閉じ、非表示の矩形も含めて通常の保存で保持する。
  await browserPage.getByRole("button", { name: "Fit", exact: true }).click();
  await expect(picker).toHaveCount(0);
  const save = browserPage.getByRole("button", { name: "保存", exact: true });
  await save.click();
  await expect(save).toBeDisabled();
  const saved = readCurrentPageDocument(taskId, taskPageId);
  expect(saved.boxes.find((box) => box.boxId === "box-title")?.categoryIds).toEqual(["cat-mark", "cat-title"]);
  expect(saved.boxes.filter((box) => box.boxId !== "box-title")).toEqual(before.boxes.filter((box) => box.boxId !== "box-title"));
  expect(saved.groups).toEqual(before.groups);
  expect(saved.relations).toEqual(before.relations);

  await browserPage.reload();
  await expect(titleBox).toContainText("複合");
  await summary.getByRole("button", { name: "すべて選択", exact: true }).click();
  const leftBox = boxButtonById({ browserPage, boxId: "box-left" });
  await titleBox.click();
  await leftBox.click({ modifiers: ["Shift"] });
  // Ctrl+Shiftの右クリック経路でも同じ画面を開き、複数矩形の混在状態を表示する。
  await stage.click({ position, button: "right", modifiers: ["Control", "Shift"] });
  await expect(title).toHaveAttribute("aria-pressed", "mixed");
  await title.click();
  await expect(title).toHaveAttribute("aria-pressed", "true");
  await expect(leftBox).toContainText("複合");
  await title.press("Escape");
  await expect(picker).toHaveCount(0);
});

test("Shift+右クリックで複数カテゴリaliasを適用し保存できる", async ({
  page: browserPage,
}) => {
  // context menuの表示前から存在するbaseline aliasを、通常のページ読込経路で利用する。
  await openDocumentTaskPage({
    browserPage,
    documentTitle: documentTestData.title,
  });
  const stage = await openDocumentAnnotationPage({
    browserPage,
    pageFileName: documentTestData.pageFileNames[0],
  });
  const titleBox = boxButtonById({
    browserPage,
    boxId: annotationBoxesTestData[0].boxId,
  });
  const { taskId, taskPageId } = await annotationPageIds(browserPage);

  // Shiftを押した右クリックではcategoryではなくalias menuを開く。
  const titleCenter = await stageClientPoint({
    stage,
    point: { x: 0.5, y: 0.125 },
  });
  await browserPage.keyboard.down("Shift");
  await browserPage.mouse.click(titleCenter.x, titleCenter.y, {
    button: "right",
  });
  await browserPage.keyboard.up("Shift");
  const aliasMenu = browserPage.getByRole("menu");
  await expect(aliasMenu).toBeVisible();
  const aliasButton = aliasMenu.getByRole("button", {
    name: categoryAliasTestData.name,
    exact: true,
  });
  await expect(aliasButton).toBeVisible();
  await expect(aliasButton).toHaveAttribute("aria-pressed", "false");
  await expect(aliasButton.locator(".alias-swatches")).toHaveCount(0);
  await expect(
    aliasMenu.getByRole("button", { name: "mark", exact: true }),
  ).toHaveCount(0);
  await aliasButton.click();
  await expect(aliasMenu).toHaveCount(0);
  await expect(titleBox.getByText("複合", { exact: true })).toHaveCount(1);

  // 適用後はaliasのカテゴリ集合が完全一致し、色見本と選択状態が表示される。
  await browserPage.keyboard.down("Shift");
  await browserPage.mouse.click(titleCenter.x, titleCenter.y, {
    button: "right",
  });
  await browserPage.keyboard.up("Shift");
  await expect(aliasButton).toHaveAttribute("aria-pressed", "true");
  await expect(aliasButton.locator(".alias-swatches span")).toHaveCount(
    categoryAliasTestData.categoryIds.length,
  );
  await browserPage.mouse.click(4, 4);
  await expect(aliasMenu).toHaveCount(0);
  const saveButton = browserPage.getByRole("button", { name: "保存", exact: true });
  await expect(saveButton).toBeEnabled();

  // 複数カテゴリ集合をcurrent stateへ保存する。
  const saveResponsePromise = browserPage.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname.endsWith("/annotations"),
  );
  await saveButton.click();
  const saveResponse = await saveResponsePromise;
  expect(saveResponse.status()).toBe(200);
  await expect(saveResponse.json()).resolves.toMatchObject({
    unchanged: false,
    stateVersion: expect.any(Number),
  });
  await expect(saveButton).toBeDisabled();

  // reload後の一覧は複合表示を維持し、DBにはaliasのカテゴリ集合だけが対象boxへ残る。
  await browserPage.reload();
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await expect(titleBox.getByText("複合", { exact: true })).toHaveCount(1);
  const currentState = readCurrentPageDocument(taskId, taskPageId);
  const actualCategoryState = currentState.boxes
    .map((box) => ({
      boxId: box.boxId,
      categoryIds: [...box.categoryIds].sort(),
    }))
    .sort((left, right) => left.boxId.localeCompare(right.boxId));
  const expectedCategoryState = annotationBoxesTestData
    .map((box) => ({
      boxId: box.boxId,
      categoryIds: [
        ...(box.boxId === annotationBoxesTestData[0].boxId
          ? categoryAliasTestData.categoryIds
          : box.categoryIds),
      ].sort(),
    }))
    .sort((left, right) => left.boxId.localeCompare(right.boxId));
  expect(actualCategoryState).toEqual(expectedCategoryState);
});

test("複数選択した矩形へカテゴリを一括適用し対象だけ保存できる", async ({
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
  const leftBox = boxButtonById({ browserPage, boxId: "box-left" });
  const rightBox = boxButtonById({ browserPage, boxId: "box-right" });
  const titleBox = boxButtonById({ browserPage, boxId: "box-title" });
  const saveButton = browserPage.getByRole("button", { name: "保存", exact: true });
  const bulkCategoryBoxIds = new Set(["box-left", "box-right"]);
  const { taskId, taskPageId } = await annotationPageIds(browserPage);
  const expectedClientBoxes = annotationBoxesTestData.map((box) => ({
    ...box,
    categoryIds: bulkCategoryBoxIds.has(box.boxId)
      ? ["cat-mark"]
      : box.categoryIds,
  }));

  // 異なるカテゴリを持つ2矩形をShiftで追加選択し、右クリックからmarkを一括適用する。
  await leftBox.click();
  await rightBox.click({ modifiers: ["Shift"] });
  await expect(leftBox).toHaveAttribute("aria-pressed", "true");
  await expect(rightBox).toHaveAttribute("aria-pressed", "true");
  await expect(titleBox).toHaveAttribute("aria-pressed", "false");
  const rightBoxData = annotationBoxesTestData.find(
    (box) => box.boxId === "box-right",
  );
  if (rightBoxData === undefined) {
    throw new Error("box-right fixture is missing");
  }
  const rightBoxCenter = await stageClientPoint({
    stage,
    point: {
      x:
        (rightBoxData.xyxyNormalized[0] + rightBoxData.xyxyNormalized[2]) /
        2,
      y:
        (rightBoxData.xyxyNormalized[1] + rightBoxData.xyxyNormalized[3]) /
        2,
    },
  });
  await browserPage.mouse.click(rightBoxCenter.x, rightBoxCenter.y, {
    button: "right",
  });
  await browserPage
    .getByRole("menu")
    .getByRole("button", { name: "mark", exact: true })
    .click();
  await expect(leftBox.getByText("mark", { exact: true })).toHaveCount(1);
  await expect(rightBox.getByText("mark", { exact: true })).toHaveCount(1);
  await expect(titleBox.getByText("title", { exact: true })).toHaveCount(1);
  await expect(saveButton).toBeEnabled();

  // 一括変更した矩形集合をcurrent stateへ保存する。
  const saveResponsePromise = browserPage.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname.endsWith("/annotations"),
  );
  await saveButton.click();
  const saveResponse = await saveResponsePromise;
  expect(saveResponse.status()).toBe(200);
  await expect(saveResponse.json()).resolves.toMatchObject({
    unchanged: false,
    stateVersion: expect.any(Number),
  });
  const savePayload = JSON.parse(
    saveResponse.request().postData() ?? "null",
  ) as AnnotationSaveRequest;
  expect(canonicalBoxes(savePayload.boxes)).toEqual(
    canonicalBoxes(expectedClientBoxes),
  );
  expect(savePayload.groups).toEqual(annotationGroupsTestData);
  expect(projectSamePageRelations(taskPageId, savePayload.relations)).toEqual(
    annotationEdgesTestData,
  );
  await expect(saveButton).toBeDisabled();

  // reload後も対象2件だけがmarkで、DB上の全矩形カテゴリ集合も非対象を含めて一致する。
  await browserPage.reload();
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await expect(leftBox.getByText("mark", { exact: true })).toHaveCount(1);
  await expect(rightBox.getByText("mark", { exact: true })).toHaveCount(1);
  await expect(titleBox.getByText("title", { exact: true })).toHaveCount(1);
  const currentState = readCurrentPageDocument(taskId, taskPageId);
  const expectedSavedBoxes = canonicalBoxes(expectedClientBoxes);
  expect(currentState.boxes).toEqual(expectedSavedBoxes);
  expect(currentState.groups).toEqual(annotationGroupsTestData);
  expect(currentState.edges).toEqual(annotationEdgesTestData);
});

test("入力欄のキー操作では矩形編集・ズーム・ページ移動を発火しない", async ({
  page: browserPage,
}) => {
  // 中間ページを開き、表示順select内のキー操作を確認する。
  await openDocumentTaskPage({
    browserPage,
    documentTitle: documentTestData.title,
  });
  const stage = await openDocumentAnnotationPage({
    browserPage,
    pageFileName: documentTestData.pageFileNames[1],
  });
  const leftColumnBox = boxButtonByText({
    browserPage,
    text: "Left column",
  });
  const orderSelect = browserPage.getByRole("combobox", {
    name: "順序",
  });
  const zoomValue = zoomValueForFitControl(browserPage);
  const saveButton = browserPage.getByRole("button", { name: "保存", exact: true });
  const originalUrl = browserPage.url();
  const originalZoomValue = await zoomValue.innerText();
  // input中のCtrl+矢印がSvelteKitのdata navigationを起動しないことをrequest境界でも数える。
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

  // 矩形を選択したまま表示順selectへfocusを移し、Deleteが矩形削除へ伝播しないことを確認する。
  await leftColumnBox.click();
  await expect(leftColumnBox).toHaveAttribute("aria-pressed", "true");
  const originalBoxState = await leftColumnBox.getAttribute("data-box-state");
  await orderSelect.focus();
  await expect(orderSelect).toBeFocused();
  await browserPage.keyboard.press("Delete");
  await expect(orderSelect).toBeFocused();
  await expect(leftColumnBox).toHaveCount(1);
  await expect(leftColumnBox).toHaveAttribute("aria-pressed", "true");
  await expect(leftColumnBox).toHaveAttribute(
    "data-box-state",
    originalBoxState ?? "",
  );
  await expect(saveButton).toBeDisabled();

  // select自身のArrowDownはoptionだけを変更し、選択矩形を移動しない。
  await browserPage.keyboard.press("ArrowDown");
  await expect(orderSelect).toBeFocused();
  await expect(orderSelect).toHaveValue("area_desc");
  await expectBoxGeometry({
    box: leftColumnBox,
    expected: {
      widthPercent: 30,
      heightPercent: 47.5,
      x1: 0.1,
      y1: 0.263,
      x2: 0.4,
      y2: 0.738,
    },
  });
  await expect(saveButton).toBeDisabled();

  // +/-はcanvas倍率を変えず、Ctrl+左右も中間ページから遷移しない。
  await browserPage.keyboard.down("Shift");
  await browserPage.keyboard.press("=");
  await browserPage.keyboard.up("Shift");
  await expect(orderSelect).toBeFocused();
  await expect(zoomValue).toHaveText(originalZoomValue);
  await browserPage.keyboard.press("-");
  await expect(orderSelect).toBeFocused();
  await expect(zoomValue).toHaveText(originalZoomValue);
  const requestCountBeforeNext = annotationDataRequestCount;
  await browserPage.keyboard.press("Control+ArrowRight");
  await passNavigationSchedulingPoint();
  await expect(orderSelect).toBeFocused();
  expect(annotationDataRequestCount).toBe(requestCountBeforeNext);
  await expect(browserPage).toHaveURL(originalUrl);
  const requestCountBeforePrevious = annotationDataRequestCount;
  await browserPage.keyboard.press("Control+ArrowLeft");
  await passNavigationSchedulingPoint();
  await expect(orderSelect).toBeFocused();
  expect(annotationDataRequestCount).toBe(requestCountBeforePrevious);
  await expect(browserPage).toHaveURL(originalUrl);
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await expect(
    browserPage.getByText(documentTestData.pageFileNames[1], { exact: true }),
  ).toBeVisible();
  await expect(leftColumnBox).toHaveCount(1);
  await expect(leftColumnBox).toHaveAttribute(
    "data-box-state",
    originalBoxState ?? "",
  );
  await expect(saveButton).toBeDisabled();

  // 実在するcomment textareaでは、Delete・+/-・Ctrl+左右がnative編集だけに使われることを確認する。
  const { taskPageId } = await annotationPageIds(browserPage);
  const db = getDatabase();
  const adminUser = { ...authenticationUserTestData, role: "admin" as const };
  updateUserProfile(
    {
      id: authenticationUserTestData.id,
      displayName: authenticationUserTestData.displayName,
      role: "admin",
    },
    adminUser,
    db,
  );
  try {
    const previewUrl = new URL(
      `${basePath}/admin/preview/${encodeURIComponent(documentTestData.folderName)}/${encodeURIComponent(documentTestData.pageFileNames[1])}`,
      browserPage.url(),
    );
    previewUrl.searchParams.set("target", `task-page:${taskPageId}`);
    await browserPage.goto(previewUrl.href);
    const previewStage = browserPage
      .getByRole("img")
      .and(browserPage.locator("[aria-busy]"));
    await expect(previewStage).toHaveAttribute("aria-busy", "false");
    const commentTextarea = browserPage.getByRole("textbox", {
      name: "コメント",
    });
    const previewZoomValue = zoomValueForFitControl(browserPage);
    const originalPreviewZoomValue = await previewZoomValue.innerText();

    await commentTextarea.fill("draft");
    await browserPage.keyboard.press("ArrowLeft");
    await browserPage.keyboard.press("Delete");
    await expect(commentTextarea).toHaveValue("draf");
    await browserPage.keyboard.type("+");
    await expect(commentTextarea).toHaveValue("draf+");
    await expect(previewZoomValue).toHaveText(originalPreviewZoomValue);
    await browserPage.keyboard.type("-");
    await expect(commentTextarea).toHaveValue("draf+-");
    await expect(previewZoomValue).toHaveText(originalPreviewZoomValue);
    await browserPage.keyboard.press("Control+ArrowLeft");
    await browserPage.keyboard.type("^");
    await expect(commentTextarea).toHaveValue("draf^+-");
    await browserPage.keyboard.press("Control+ArrowRight");
    await browserPage.keyboard.type("$");
    await expect(commentTextarea).toHaveValue("draf^+-$");
    await expect(commentTextarea).toBeFocused();
    await expect(previewZoomValue).toHaveText(originalPreviewZoomValue);
  } finally {
    updateUserProfile(
      {
        id: authenticationUserTestData.id,
        displayName: authenticationUserTestData.displayName,
        role: "annotator",
      },
      adminUser,
      db,
    );
  }
});

test("四隅のハンドルで矩形をリサイズできる", async ({ page: browserPage }) => {
  // 小さな表示倍率で生じるポインターの1pxの丸めを避け、細かな座標変化を検証する。
  await browserPage.setViewportSize({ width: 1600, height: 1200 });
  // document fixtureの2ページ目を開き、resize対象の左列矩形を単一選択する。
  await openDocumentTaskPage({
    browserPage,
    documentTitle: documentTestData.title,
  });
  const stage = await openDocumentAnnotationPage({
    browserPage,
    pageFileName: documentTestData.pageFileNames[1],
  });
  const leftColumnBox = boxButtonByText({
    browserPage,
    text: "Left column",
  });
  await leftColumnBox.click();
  await expect(leftColumnBox).toHaveAttribute("aria-pressed", "true");

  // 右下のハンドルをdragし、矩形の右端と下端が拡張されることを確認する。
  await dragOnStage({
    browserPage,
    stage,
    from: { x: 0.4, y: 0.7375 },
    to: { x: 0.48, y: 0.7975 },
  });

  await expectBoxGeometry({
    box: leftColumnBox,
    expected: {
      widthPercent: 38,
      heightPercent: 53.5,
      x1: 0.1,
      y1: 0.263,
      x2: 0.48,
      y2: 0.798,
    },
  });

  // 小さい矩形を数倍へ拡大しても、右下ハンドルと反対側の左上座標は固定する。
  const smallBox = boxButtonById({ browserPage, boxId: "box-small" });
  await smallBox.click();
  await dragOnStage({
    browserPage,
    stage,
    from: { x: 0.5667, y: 0.9 },
    to: { x: 0.9, y: 0.98 },
  });
  await expectBoxGeometry({
    box: smallBox,
    expected: {
      widthPercent: 46.67,
      heightPercent: 18,
      x1: 0.433,
      y1: 0.8,
      x2: 0.9,
      y2: 0.98,
    },
  });

  // 続けて左上ハンドルを拡張しても、反対側の右下座標は固定する。
  await dragOnStage({
    browserPage,
    stage,
    from: { x: 0.4333, y: 0.8 },
    to: { x: 0.2, y: 0.5 },
  });
  await expectBoxGeometry({
    box: smallBox,
    expected: {
      widthPercent: 70,
      heightPercent: 48,
      x1: 0.2,
      y1: 0.5,
      x2: 0.9,
      y2: 0.98,
    },
  });
});

test("矩形を単一・追加・範囲選択しEscapeで解除できる", async ({
  page: browserPage,
}) => {
  // document fixtureの2ページ目を開き、各選択操作で使う4矩形を特定する。
  await openDocumentTaskPage({
    browserPage,
    documentTitle: documentTestData.title,
  });
  const stage = await openDocumentAnnotationPage({
    browserPage,
    pageFileName: documentTestData.pageFileNames[1],
  });
  const titleBox = boxButtonByText({
    browserPage,
    text: "Fixture title",
  });
  const leftColumnBox = boxButtonByText({
    browserPage,
    text: "Left column",
  });
  const rightColumnBox = boxButtonByText({
    browserPage,
    text: "Right column",
  });
  const smallBox = boxButtonById({
    browserPage,
    boxId: "box-small",
  });

  // 通常clickでは対象だけが選択されることを確認する。
  await titleBox.click();
  await expect(titleBox).toHaveAttribute("aria-pressed", "true");
  await expect(leftColumnBox).toHaveAttribute("aria-pressed", "false");

  // Shift+clickでは既存選択を維持して対象を追加できることを確認する。
  await leftColumnBox.click({ modifiers: ["Shift"] });
  await expect(titleBox).toHaveAttribute("aria-pressed", "true");
  await expect(leftColumnBox).toHaveAttribute("aria-pressed", "true");

  // 選択済み矩形のShift+clickでは、その矩形だけを選択解除できることを確認する。
  await titleBox.click({ modifiers: ["Shift"] });
  await expect(titleBox).toHaveAttribute("aria-pressed", "false");
  await expect(leftColumnBox).toHaveAttribute("aria-pressed", "true");

  // 空き領域からの範囲選択では、選択範囲と交差する左右列だけが選択されることを確認する。
  await dragOnStage({
    browserPage,
    stage,
    from: { x: 0.05, y: 0.24 },
    to: { x: 0.95, y: 0.75 },
  });
  await expect(titleBox).toHaveAttribute("aria-pressed", "false");
  await expect(leftColumnBox).toHaveAttribute("aria-pressed", "true");
  await expect(rightColumnBox).toHaveAttribute("aria-pressed", "true");
  await expect(smallBox).toHaveAttribute("aria-pressed", "false");

  // Escapeではすべての矩形選択が解除されることを確認する。
  await browserPage.keyboard.press("Escape");
  for (const box of [titleBox, leftColumnBox, rightColumnBox, smallBox]) {
    await expect(box).toHaveAttribute("aria-pressed", "false");
  }
});
