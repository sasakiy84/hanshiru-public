import { basePath } from "../src/lib/server/base-path.js";
import { expect, test } from "./fixtures/playwright-test";
import {
  annotationBoxesTestData,
  annotationEdgesTestData,
  annotationGroupsTestData,
  savedAnnotationsTestData,
} from "./fixtures/annotations";
import { documentTestData } from "./fixtures/document";
import {
  groupTypesTestData,
  relationTypesTestData,
} from "./fixtures/graph-types";
import type { AnnotationBox } from "../src/lib/types/domain";
import {
  boxButtonById,
  annotationPageIds,
  edgeButtonByEndpoints,
  groupButtonById as groupButtonByIdLocator,
  openDocumentAnnotationPage,
  openDocumentTaskPage,
} from "./utils/annotation-board";
import {
  canonicalBoxes,
  readCurrentPageDocument,
} from "./utils/annotation-state";
import type { Locator } from "@playwright/test";

async function renderedPixel(
  stage: Locator,
  point: { x: number; y: number },
): Promise<number[]> {
  return stage.evaluate((element, point) => {
    const layers = element.querySelectorAll("canvas");
    if (layers.length === 0)
      throw new Error("Annotation image is not rendered.");
    const composite = document.createElement("canvas");
    composite.width = layers[0].width;
    composite.height = layers[0].height;
    const context = composite.getContext("2d");
    if (context === null) throw new Error("Canvas context is unavailable.");
    for (const layer of layers) context.drawImage(layer, 0, 0);
    return Array.from(
      context.getImageData(
        Math.floor(point.x * composite.width),
        Math.floor(point.y * composite.height),
        1,
        1,
      ).data,
    );
  }, point);
}

test("狭い画面でも表示設定のスライダーを操作できる", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDocumentTaskPage({
    browserPage: page,
    documentTitle: documentTestData.title,
  });
  await openDocumentAnnotationPage({
    browserPage: page,
    pageFileName: documentTestData.pageFileNames[0],
  });
  await page.getByText("表示設定", { exact: true }).click();
  const stroke = page.getByRole("slider", { name: "枠線の太さ", exact: true });
  const fill = page.getByRole("slider", {
    name: "背景の不透明度",
    exact: true,
  });
  await expect(stroke).toBeInViewport({ ratio: 1 });
  await stroke.press("End");
  await expect(stroke).toHaveValue("8");
  await expect(fill).toBeInViewport({ ratio: 1 });
  await fill.press("Home");
  await expect(fill).toHaveValue("0");
});

test("表示設定で枠線と背景を調整でき、ページ移動と再読み込みでも設定を保つ", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openDocumentTaskPage({
    browserPage: page,
    documentTitle: documentTestData.title,
  });
  const stage = await openDocumentAnnotationPage({
    browserPage: page,
    pageFileName: documentTestData.pageFileNames[0],
  });
  await expect(page).toHaveTitle(`ページ 1 - ${documentTestData.title} - Hanshiru`);
  await expect(page.getByRole("heading", { name: "ページ 1/4", exact: true })).toBeVisible();
  await page.getByText("表示設定", { exact: true }).click();
  const stroke = page.getByRole("slider", {
    name: "枠線の太さ",
    exact: true,
  });
  const fill = page.getByRole("slider", {
    name: "背景の不透明度",
    exact: true,
  });
  await expect(stroke).toHaveValue("2");
  await expect(fill).toHaveValue("0.08");

  // 枠の外側と矩形中央の描画結果で、スライダーが実際の画像へ反映されたことを確認する。
  const imageBounds = await stage.boundingBox();
  if (imageBounds === null) throw new Error("Annotation image is not visible.");
  const borderPoint = { x: 0.1 - 3 / imageBounds.width, y: 0.5 };
  const originalBorder = await renderedPixel(stage, borderPoint);
  await page.getByText("枠線の太さ", { exact: true }).click();
  await expect(stroke).toBeFocused();
  await stroke.press("End");
  await expect(stroke).toHaveValue("8");
  await expect
    .poll(() => renderedPixel(stage, borderPoint))
    .not.toEqual(originalBorder);

  await page.getByText("背景の不透明度", { exact: true }).click();
  await expect(fill).toBeFocused();
  await fill.press("End");
  await expect(fill).toHaveValue("1");
  await expect
    .poll(() => renderedPixel(stage, { x: 0.25, y: 0.5 }))
    .toEqual([204, 102, 119, 255]);
  const opaqueFill = await renderedPixel(stage, { x: 0.25, y: 0.5 });
  await fill.press("Home");
  await expect(fill).toHaveValue("0");
  await expect
    .poll(() => renderedPixel(stage, { x: 0.25, y: 0.5 }))
    .not.toEqual(opaqueFill);

  // モードごとに既定値と変更後の設定を保持する。
  const graphMode = page.getByRole("button", { name: "グラフ", exact: true });
  await graphMode.click();
  await expect(stroke).toHaveValue("1");
  await expect(fill).toHaveValue("0.06");
  await fill.press("End");
  await expect(fill).toHaveValue("1");
  await page.getByRole("button", { name: "矩形", exact: true }).click();
  await expect(stroke).toHaveValue("8");
  await expect(fill).toHaveValue("0");
  await expect(
    page.getByRole("button", { name: "保存", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "元に戻す", exact: true }),
  ).toBeDisabled();

  await page.getByRole("button", { name: "次", exact: true }).click();
  await expect(stage).toHaveAccessibleName(
    `${documentTestData.folderName}/${documentTestData.pageFileNames[1]}`,
  );
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await expect(page).toHaveTitle(`ページ 2 - ${documentTestData.title} - Hanshiru`);
  await expect(page.getByRole("heading", { name: "ページ 2/4", exact: true })).toBeVisible();
  await page.getByText("表示設定", { exact: true }).click();
  await expect(stroke).toHaveValue("8");
  await expect(fill).toHaveValue("0");
  await page.reload();
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await page.getByText("表示設定", { exact: true }).click();
  await expect(stroke).toHaveValue("8");
  await expect(fill).toHaveValue("0");
  await graphMode.click();
  await expect(stroke).toHaveValue("1");
  await expect(fill).toHaveValue("1");
});

test("seedされた画像・矩形・group・edgeを表示できる", async ({
  page: browserPage,
}) => {
  // setup project の保存済み認証状態で、seed済みtaskの進捗を確認する。
  await browserPage.goto(`${basePath}/tasks`);
  const seededTaskRow = browserPage
    .getByRole("row")
    .filter({ hasText: documentTestData.title });
  await expect(seededTaskRow).toContainText(
    `${savedAnnotationsTestData.length} / ${documentTestData.pageFileNames.length}`,
  );
  await seededTaskRow.getByRole("link", { name: "開く" }).click();

  // task詳細には4ページすべてのcardとpreview画像が読み込まれる。
  for (const [index, fileName] of documentTestData.pageFileNames.entries()) {
    const pageCard = browserPage
      .getByRole("link", { name: new RegExp(`ページ ${index + 1}`) })
      .filter({ hasText: fileName });
    await expect(pageCard).toBeVisible();
    const previewImage = pageCard.locator("img");
    await expect(previewImage).toBeVisible();
    await expect
      .poll(
        async () =>
          await previewImage.evaluate(
            (image: HTMLImageElement) => image.naturalWidth,
          ),
      )
      .toBeGreaterThan(0);
  }
  const stage = await openDocumentAnnotationPage({
    browserPage,
    pageFileName: documentTestData.pageFileNames[0],
  });

  // 1ページ目のgraph fixtureから、画像と4矩形が復元される。
  await expect(stage).toBeVisible();
  await expect(
    browserPage.getByRole("heading", { name: "矩形", exact: true }),
  ).toHaveCount(0);
  const boxRows = browserPage
    .getByRole("list", { name: "矩形" })
    .getByRole("listitem");
  await expect(boxRows).toHaveCount(annotationBoxesTestData.length);
  for (const box of annotationBoxesTestData) {
    const boxState = await boxButtonById({
      browserPage,
      boxId: box.boxId,
    }).getAttribute("data-box-state");
    expect(
      canonicalBoxes([JSON.parse(boxState ?? "null") as AnnotationBox]),
    ).toEqual(canonicalBoxes([box]));
  }

  const bounds = await stage.boundingBox();
  if (bounds === null) throw new Error("Annotation image is unavailable.");
  await stage.hover({
    position: { x: bounds.width * 0.75, y: bounds.height * 0.5 },
  });
  await expect(
    browserPage
      .getByRole("status")
      .getByText("illustration, photo", { exact: true }),
  ).toBeVisible();
  await expect(
    boxButtonById({ browserPage, boxId: "box-right" }).getByText("複合", {
      exact: true,
    }),
  ).toBeVisible();
  await stage.hover({
    position: { x: bounds.width * 0.25, y: bounds.height * 0.5 },
  });
  await expect(
    browserPage.getByRole("status").getByText("main_text", { exact: true }),
  ).toBeVisible();
  await stage.hover({
    position: { x: bounds.width * 0.5, y: bounds.height * 0.85 },
  });
  await expect(
    browserPage.getByRole("status").getByText("未分類", { exact: true }),
  ).toBeVisible();

  // graph modeでは、seed済みedgeとrelation typeが表示される。
  await browserPage
    .getByRole("button", { name: "グラフ", exact: true })
    .click();
  const edgeRows = browserPage
    .getByRole("list", { name: "関連" })
    .getByRole("listitem");
  await expect(edgeRows).toHaveCount(annotationEdgesTestData.length);
  const seededEdgeButton = edgeButtonByEndpoints({
    browserPage,
    source: annotationEdgesTestData[0].source,
    target: annotationEdgesTestData[0].target,
  });
  await expect(seededEdgeButton).toContainText(relationTypesTestData[0].name);
  expect(
    JSON.parse(
      (await seededEdgeButton.getAttribute("data-edge-state")) ?? "null",
    ) as unknown,
  ).toEqual(annotationEdgesTestData[0]);

  // group tabでは、入れ子を含むgroupと各group typeが表示される。
  await browserPage.getByRole("tab", { name: "グループ", exact: true }).click();
  const groupRows = browserPage
    .getByRole("list", { name: "グループ" })
    .getByRole("listitem");
  await expect(groupRows).toHaveCount(annotationGroupsTestData.length);
  for (const group of annotationGroupsTestData) {
    const groupButton = groupButtonByIdLocator({
      browserPage,
      groupId: group.groupId,
    });
    const groupState = await groupButton.getAttribute("data-group-state");
    expect(JSON.parse(groupState ?? "null") as unknown).toEqual(group);
  }
  for (const groupType of groupTypesTestData) {
    await expect(groupRows.filter({ hasText: groupType.name })).toBeVisible();
  }
});

test("カテゴリ表示をボタンとCtrl+Aで切り替え、ページ移動後も設定と非表示の注釈を保持する", async ({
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
  const boxRows = browserPage
    .getByRole("list", { name: "矩形" })
    .getByRole("listitem");
  const { taskId, taskPageId } = await annotationPageIds(browserPage);
  const before = readCurrentPageDocument(taskId, taskPageId);
  const summary = browserPage.getByRole("region", { name: "カテゴリ要約" });
  const title = summary.getByRole("button", { name: "title 1", exact: true });
  const mainText = summary.getByRole("button", {
    name: "main_text 1",
    exact: true,
  });
  const photo = summary.getByRole("button", { name: "photo 1", exact: true });
  const illustration = summary.getByRole("button", {
    name: "illustration 1",
    exact: true,
  });
  const figureCaption = summary.getByRole("button", {
    name: "figure_caption 0",
    exact: true,
  });
  const selectAll = summary.getByRole("button", {
    name: "すべて選択",
    exact: true,
  });
  const deselectAll = summary.getByRole("button", {
    name: "すべて解除",
    exact: true,
  });
  const save = browserPage.getByRole("button", { name: "保存", exact: true });

  await expect(
    browserPage.getByRole("combobox", { name: "カテゴリ", exact: true }),
  ).toHaveCount(0);
  await expect(figureCaption).toHaveAttribute("aria-pressed", "true");
  const categoryCount = await summary.getByRole("listitem").count();
  await expect(summary.getByRole("button", { pressed: true })).toHaveCount(
    categoryCount,
  );
  await expect(boxRows).toHaveCount(annotationBoxesTestData.length);
  await expect(selectAll).toBeDisabled();
  // 入力欄では文字を全選択し、それ以外ではカテゴリ表示を切り替える。
  await boxButtonById({ browserPage, boxId: "box-title" }).click();
  const text = browserPage.getByRole("textbox", {
    name: "テキスト",
    exact: true,
  });
  await text.press("Control+a");
  expect(
    await text.evaluate((element) =>
      element instanceof HTMLTextAreaElement
        ? {
            start: element.selectionStart,
            end: element.selectionEnd,
            length: element.value.length,
          }
        : null,
    ),
  ).toEqual({
    start: 0,
    end: "Fixture title".length,
    length: "Fixture title".length,
  });
  await expect(summary.getByRole("button", { pressed: true })).toHaveCount(
    categoryCount,
  );
  await browserPage.getByRole("button", { name: "Fit", exact: true }).click();
  await browserPage.keyboard.down("Control");
  await browserPage.keyboard.down("a");
  await expect(summary.getByRole("button", { pressed: true })).toHaveCount(0);
  await expect(boxRows).toHaveCount(0);
  await browserPage.keyboard.down("a");
  await expect(summary.getByRole("button", { pressed: true })).toHaveCount(0);
  await browserPage.keyboard.up("a");
  await browserPage.keyboard.up("Control");
  await browserPage.keyboard.press("Control+a");
  await expect(summary.getByRole("button", { pressed: true })).toHaveCount(
    categoryCount,
  );
  await expect(boxRows).toHaveCount(annotationBoxesTestData.length);
  await browserPage.getByText("表示設定", { exact: true }).click();
  await browserPage
    .getByRole("slider", { name: "背景の不透明度", exact: true })
    .press("End");
  await expect
    .poll(() => renderedPixel(stage, { x: 0.25, y: 0.5 }))
    .toEqual([204, 102, 119, 255]);

  // 複数のカテゴリを解除すると、一覧と画像上の矩形が同時に消える。
  await mainText.click();
  await title.click();
  await expect(mainText).toHaveAttribute("aria-pressed", "false");
  await expect(title).toHaveAttribute("aria-pressed", "false");
  await expect(boxRows).toHaveCount(2);
  await browserPage.keyboard.press("Control+a");
  await expect(summary.getByRole("button", { pressed: true })).toHaveCount(
    categoryCount,
  );
  await mainText.click();
  await title.click();
  await expect(boxRows).toHaveCount(2);
  await expect
    .poll(() => renderedPixel(stage, { x: 0.25, y: 0.5 }))
    .not.toEqual([204, 102, 119, 255]);
  await figureCaption.click();
  await browserPage.reload();
  await expect(mainText).toHaveAttribute("aria-pressed", "false");
  await expect(title).toHaveAttribute("aria-pressed", "false");
  await expect(figureCaption).toHaveAttribute("aria-pressed", "false");
  await expect(boxRows).toHaveCount(2);

  // 矩形がないページでもカテゴリを表示し、ブラウザに保存した選択を引き継ぐ。
  await openDocumentTaskPage({
    browserPage,
    documentTitle: documentTestData.title,
  });
  await openDocumentAnnotationPage({
    browserPage,
    pageFileName: documentTestData.pageFileNames[3],
  });
  await expect(
    summary.getByRole("button", { name: "title 0", exact: true }),
  ).toHaveAttribute("aria-pressed", "false");
  await expect(figureCaption).toHaveAttribute("aria-pressed", "false");
  await expect(boxRows).toHaveCount(0);
  await expect(deselectAll).toBeEnabled();
  await deselectAll.click();
  await figureCaption.click();
  await expect(figureCaption).toHaveAttribute("aria-pressed", "true");
  await expect(deselectAll).toBeEnabled();
  await deselectAll.click();
  await expect(deselectAll).toBeDisabled();
  await browserPage.reload();
  await expect(summary.getByRole("button", { pressed: true })).toHaveCount(0);
  await openDocumentTaskPage({
    browserPage,
    documentTitle: documentTestData.title,
  });
  await openDocumentAnnotationPage({
    browserPage,
    pageFileName: documentTestData.pageFileNames[0],
  });
  await expect(deselectAll).toBeDisabled();
  await expect(boxRows).toHaveCount(0);
  await expect(summary.getByRole("button", { pressed: true })).toHaveCount(0);
  await expect(save).toBeDisabled();
  expect(readCurrentPageDocument(taskId, taskPageId)).toEqual(before);

  // 複数カテゴリを持つ矩形は、どれか一つを選ぶと重複せず表示する。
  await title.click();
  await photo.click();
  await illustration.click();
  await expect(boxRows).toHaveCount(2);
  await photo.click();
  await expect(boxRows).toHaveCount(2);
  const titleBox = boxButtonById({ browserPage, boxId: "box-title" });
  await titleBox.click();
  await browserPage.keyboard.press("Shift+ArrowRight");
  await expect(save).toBeEnabled();

  // 選択中の矩形も非表示にしてDeleteを押し、保存payloadには全矩形が残ることを確認する。
  await deselectAll.click();
  await browserPage.keyboard.press("Delete");
  await expect(boxRows).toHaveCount(0);
  await save.click();
  await expect(save).toBeDisabled();
  const saved = readCurrentPageDocument(taskId, taskPageId);
  expect(saved.boxes).toHaveLength(before.boxes.length);
  expect(saved.boxes.filter((box) => box.boxId !== "box-title")).toEqual(
    before.boxes.filter((box) => box.boxId !== "box-title"),
  );
  expect(saved.groups).toEqual(before.groups);
  expect(saved.relations).toEqual(before.relations);
  await selectAll.click();
  await expect(boxRows).toHaveCount(annotationBoxesTestData.length);
  await expect(summary.getByRole("button", { pressed: true })).toHaveCount(
    categoryCount,
  );
  await expect
    .poll(() => renderedPixel(stage, { x: 0.25, y: 0.5 }))
    .toEqual([204, 102, 119, 255]);
  await browserPage.reload();
  await expect(boxRows).toHaveCount(annotationBoxesTestData.length);
  await expect(summary.getByRole("button", { pressed: true })).toHaveCount(
    categoryCount,
  );
});
