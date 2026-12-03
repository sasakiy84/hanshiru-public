import { expect, test } from "./fixtures/playwright-test";
import {
  annotationBoxesTestData,
  savedAnnotationsTestData,
} from "./fixtures/annotations";
import { documentTestData } from "./fixtures/document";
import {
  groupTypesTestData,
  relationTypesTestData,
} from "./fixtures/graph-types";
import {
  importSnapshotsTestData,
  importSourceTestData,
} from "./fixtures/imports";
import {
  boxButtonById,
  expectBoxGeometry,
  annotationPageIds,
  openDocumentAnnotationPage,
  openDocumentTaskPage,
  stageClientPoint,
} from "./utils/annotation-board";
import {
  readCurrentPageDocument,
  canonicalBoxes,
  readTaskPageSaveState,
} from "./utils/annotation-state";

test("import previewは内容を表示するが保存・カテゴリ・graph編集はできない", async ({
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

  // 保存済みページへimport sourceをpreview modeで明示的に読み込む。
  await browserPage.getByRole("checkbox", { name: "プレビュー" }).check();
  const importSourceSelect = browserPage.getByRole("combobox", {
    name: "ロード元",
  });
  await importSourceSelect.selectOption(importSourceTestData.id);
  await expect(importSourceSelect).toHaveValue(importSourceTestData.id);
  await expect(
    browserPage.getByRole("button", { name: "import を読み込む" }),
  ).toHaveCount(0);
  await expect(browserPage).toHaveURL((url) =>
    url.searchParams.has("loadImport"),
  );
  await expect(stage).toHaveAttribute("aria-busy", "false");

  const currentUrl = new URL(browserPage.url());
  expect(currentUrl.searchParams.get("importSourceId")).toBe(
    importSourceTestData.id,
  );
  expect(currentUrl.searchParams.get("previewImport")).toBe("1");
  expect(currentUrl.searchParams.get("loadImport")).toBe("1");

  // 候補の矩形を閲覧できる。
  const previewSnapshot = importSnapshotsTestData[0];
  const boxList = browserPage.getByRole("list", { name: "矩形" });
  await expect(boxList.getByRole("button")).toHaveCount(
    previewSnapshot.boxes.length,
  );
  for (const box of previewSnapshot.boxes) {
    if (box.text !== null) {
      await expect(boxList.getByText(box.text, { exact: true })).toBeVisible();
    }
  }
  const previewHeading = previewSnapshot.boxes[0];
  const previewHeadingCenter = await stageClientPoint({
    stage,
    point: {
      x:
        (previewHeading.xyxyNormalized[0] + previewHeading.xyxyNormalized[2]) /
        2,
      y:
        (previewHeading.xyxyNormalized[1] + previewHeading.xyxyNormalized[3]) /
        2,
    },
  });
  await browserPage.mouse.click(
    previewHeadingCenter.x,
    previewHeadingCenter.y,
    {
      button: "right",
    },
  );
  await expect(browserPage.getByRole("menu")).toHaveCount(0);
  await boxButtonById({
    browserPage,
    boxId: previewHeading.boxId,
  }).click();
  await browserPage
    .getByRole("button", { name: "グラフ", exact: true })
    .click();
  const edgeRows = browserPage
    .getByRole("list", { name: "関連" })
    .getByRole("listitem");
  await expect(edgeRows).toHaveCount(previewSnapshot.edges.length);

  // previewでは保存、カテゴリ適用、graph source指定、即時保存dialogを利用できない。
  await expect(browserPage.getByRole("button", { name: "保存", exact: true })).toHaveCount(
    0,
  );
  await expect(
    browserPage.getByRole("button", { name: "mark", exact: true }),
  ).toHaveCount(0);
  await expect(
    browserPage.getByRole("button", { name: "source として選択" }),
  ).toBeDisabled();
  await expect(
    browserPage.getByRole("checkbox", {
      name: relationTypesTestData[0].name,
    }),
  ).toHaveCount(0);
  await expect(
    browserPage.getByRole("button", { name: "source を付け替え" }),
  ).toHaveCount(0);
  await expect(
    browserPage.getByRole("button", { name: "target を付け替え" }),
  ).toHaveCount(0);
  await expect(
    browserPage.getByRole("button", { name: "削除", exact: true }),
  ).toHaveCount(0);
  await browserPage.keyboard.press("Delete");
  await expect(edgeRows).toHaveCount(previewSnapshot.edges.length);

  // group側も別の編集UIを露出せず、Deleteでfixture graphを変更しない。
  await browserPage.getByRole("tab", { name: "グループ", exact: true }).click();
  const groupRows = browserPage
    .getByRole("list", { name: "グループ" })
    .getByRole("listitem");
  await expect(groupRows).toHaveCount(previewSnapshot.groups.length);
  const groupsPanel = browserPage.locator("#graph-panel-groups");
  await expect(
    groupsPanel.getByRole("checkbox", { name: groupTypesTestData[0].name }),
  ).toHaveCount(0);
  await expect(
    groupsPanel.getByRole("button", { name: "member を追加" }),
  ).toHaveCount(0);
  await expect(
    groupsPanel.getByRole("button", { name: "削除", exact: true }),
  ).toHaveCount(0);
  await expect(
    browserPage
      .getByRole("region", { name: "group member" })
      .getByRole("button"),
  ).toHaveCount(0);
  await browserPage.keyboard.press("Delete");
  await expect(groupRows).toHaveCount(previewSnapshot.groups.length);

  const importSaveDialog = browserPage.getByRole("dialog").filter({
    has: browserPage.getByRole("heading", {
      name: "候補を作業ページに保存しますか？",
    }),
  });
  await expect(importSaveDialog).not.toBeVisible();
});

test("editable importを即時保存するとreload後もcurrent stateを復元できる", async ({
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

  // 保存済みページへimport snapshotを編集可能な状態で明示的に読み込む。
  const previewCheckbox = browserPage.getByRole("checkbox", {
    name: "プレビュー",
  });
  await previewCheckbox.uncheck();
  await browserPage
    .getByRole("combobox", { name: "ロード元" })
    .selectOption(importSourceTestData.id);
  await expect(browserPage).toHaveURL((url) =>
    url.searchParams.has("loadImport"),
  );
  await expect(stage).toHaveAttribute("aria-busy", "false");

  // 保存時の履歴置換がimport以外のqueryとhashを維持するよう、同じ読込URLへ補助状態を付ける。
  const importUrl = new URL(browserPage.url());
  importUrl.searchParams.set("review", "retained");
  importUrl.hash = "import-state";
  await browserPage.goto(importUrl.href);
  await expect(stage).toHaveAttribute("aria-busy", "false");

  const previewSnapshot = importSnapshotsTestData[0];
  const boxList = browserPage.getByRole("list", { name: "矩形" });
  await expect(boxList.getByRole("button")).toHaveCount(
    previewSnapshot.boxes.length,
  );
  const importSaveDialog = browserPage.getByRole("dialog").filter({
    has: browserPage.getByRole("heading", {
      name: "候補を作業ページに保存しますか？",
    }),
  });
  await expect(importSaveDialog).toBeVisible();
  const historyLengthBeforeSave = await browserPage.evaluate(
    () => window.history.length,
  );

  // 読み込み直後のdialogから保存し、current stateをimport内容へ更新する。
  const saveResponsePromise = browserPage.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname.endsWith("/annotations"),
  );
  await importSaveDialog.getByRole("button", { name: "保存", exact: true }).click();
  const saveResponse = await saveResponsePromise;
  expect(saveResponse.status()).toBe(200);
  expect(await saveResponse.json()).toMatchObject({
    unchanged: false,
    stateVersion: expect.any(Number),
  });
  await expect(importSaveDialog).not.toBeVisible();
  await expect(browserPage).toHaveURL(
    (url) => !url.searchParams.has("loadImport"),
  );
  const savedUrl = new URL(browserPage.url());
  expect(savedUrl.searchParams.get("importSourceId")).toBe(
    importSourceTestData.id,
  );
  expect(savedUrl.searchParams.get("review")).toBe("retained");
  expect(savedUrl.hash).toBe("#import-state");
  expect(await browserPage.evaluate(() => window.history.length)).toBe(
    historyLengthBeforeSave,
  );
  await expect(
    browserPage.getByRole("button", { name: "保存", exact: true }),
  ).toBeDisabled();

  // 通常navigation後にbrowser historyで戻っても、一度きりのimport queryを内部状態から復活させない。
  const savedPageUrl = browserPage.url();
  await browserPage.keyboard.press("Control+ArrowRight");
  await expect(
    browserPage.getByText(documentTestData.pageFileNames[1], { exact: true }),
  ).toBeVisible();
  await browserPage.goBack();
  await expect(browserPage).toHaveURL(savedPageUrl);
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await expect(importSaveDialog).not.toBeVisible();
  await expect(
    browserPage.getByRole("button", { name: "保存", exact: true }),
  ).toBeDisabled();

  // 保存後のreloadではimportを再読込せず、保存済みcurrent stateから同じ矩形をcleanに復元する。
  await browserPage.reload();
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await expect(importSaveDialog).not.toBeVisible();
  await expect(boxList.getByRole("button")).toHaveCount(
    previewSnapshot.boxes.length,
  );
  const expectedCategoryNames = new Map<string, string>([
    ["cat-title", "title"],
    ["cat-main-text", "main_text"],
  ]);
  for (const box of previewSnapshot.boxes) {
    const restoredBox = boxButtonById({
      browserPage,
      boxId: box.boxId,
    });
    await expectBoxGeometry({
      box: restoredBox,
      expected: {
        widthPercent: (box.xyxyNormalized[2] - box.xyxyNormalized[0]) * 100,
        heightPercent: (box.xyxyNormalized[3] - box.xyxyNormalized[1]) * 100,
        x1: box.xyxyNormalized[0],
        y1: box.xyxyNormalized[1],
        x2: box.xyxyNormalized[2],
        y2: box.xyxyNormalized[3],
      },
    });
    for (const categoryId of box.categoryIds) {
      const categoryName = expectedCategoryNames.get(categoryId);
      expect(categoryName).toBeDefined();
      await expect(restoredBox).toContainText(categoryName ?? "");
    }
  }
  await expect(
    browserPage.getByRole("button", { name: "保存", exact: true }),
  ).toBeDisabled();

  // 矩形候補からはgroupとedgeを生成しない。
  await browserPage
    .getByRole("button", { name: "グラフ", exact: true })
    .click();
  const restoredEdgeRows = browserPage
    .getByRole("list", { name: "関連" })
    .getByRole("listitem");
  await expect(restoredEdgeRows).toHaveCount(previewSnapshot.edges.length);
  await browserPage.getByRole("tab", { name: "グループ", exact: true }).click();
  const restoredGroupRows = browserPage
    .getByRole("list", { name: "グループ" })
    .getByRole("listitem");
  await expect(restoredGroupRows).toHaveCount(previewSnapshot.groups.length);
});

test("importを保存せず編集継続して追加変更と一緒に後から保存できる", async ({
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

  // editable importを読み込み、即時保存せずに編集を続ける。
  await browserPage
    .getByRole("combobox", { name: "ロード元" })
    .selectOption(importSourceTestData.id);
  await expect(browserPage).toHaveURL((url) =>
    url.searchParams.has("loadImport"),
  );
  await expect(stage).toHaveAttribute("aria-busy", "false");
  const importSaveDialog = browserPage.getByRole("dialog").filter({
    has: browserPage.getByRole("heading", {
      name: "候補を作業ページに保存しますか？",
    }),
  });
  await expect(importSaveDialog).toBeVisible();
  await importSaveDialog.getByRole("button", { name: "編集を続ける" }).click();
  await expect(importSaveDialog).not.toBeVisible();

  // import矩形へ右クリックで追加のカテゴリ変更を加え、toolbarからまとめて保存する。
  const importedBox = importSnapshotsTestData[0].boxes[0];
  const editedBox = boxButtonById({
    browserPage,
    boxId: importedBox.boxId,
  });
  const importedBoxCenter = await stageClientPoint({
    stage,
    point: {
      x: (importedBox.xyxyNormalized[0] + importedBox.xyxyNormalized[2]) / 2,
      y: (importedBox.xyxyNormalized[1] + importedBox.xyxyNormalized[3]) / 2,
    },
  });
  await browserPage.mouse.click(importedBoxCenter.x, importedBoxCenter.y, {
    button: "right",
  });
  await browserPage
    .getByRole("menu")
    .getByRole("button", { name: "mark", exact: true })
    .click();
  await expect(editedBox).toContainText("mark");
  // 自動読み込みも未保存の編集を保護し、キャンセル後は元のロード元を表示する。
  const sourceSelect = browserPage.getByRole("combobox", { name: "ロード元" });
  await sourceSelect.selectOption("");
  const dirtyDialog = browserPage.getByRole("dialog").filter({
    has: browserPage.getByRole("heading", { name: "未保存の編集があります" }),
  });
  await expect(dirtyDialog).toBeVisible();
  await dirtyDialog
    .getByRole("button", { name: "キャンセル", exact: true })
    .click();
  await expect(sourceSelect).toHaveValue(importSourceTestData.id);
  await expect(editedBox).toContainText("mark");
  const saveButton = browserPage.getByRole("button", { name: "保存", exact: true });
  await expect(saveButton).toBeEnabled();
  const saveResponsePromise = browserPage.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname.endsWith("/annotations"),
  );
  await saveButton.click();
  const saveResponse = await saveResponsePromise;
  expect(saveResponse.status()).toBe(200);
  expect(await saveResponse.json()).toMatchObject({
    unchanged: false,
    stateVersion: expect.any(Number),
  });

  // 保存成功後はcomponentを作り直さず、`loadImport`だけを履歴の現在entryから除く。
  await expect(saveButton).toBeDisabled();
  await expect(browserPage).toHaveURL(
    (url) => !url.searchParams.has("loadImport"),
  );

  // reload後はimport全体と後から加えたcategoryを同じcurrent stateから復元する。
  await browserPage.reload();
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await expect(importSaveDialog).not.toBeVisible();
  await expect(
    browserPage.getByRole("list", { name: "矩形" }).getByRole("button"),
  ).toHaveCount(importSnapshotsTestData[0].boxes.length);
  await expect(editedBox).toContainText("Imported preview heading");
  await expect(editedBox).toContainText("mark");
  await expect(editedBox).not.toContainText("title");
  const untouchedBox = boxButtonById({
    browserPage,
    boxId: importSnapshotsTestData[0].boxes[1].boxId,
  });
  await expect(untouchedBox).toContainText("Imported preview body");
  await expect(untouchedBox).toContainText("main_text");
  await expect(saveButton).toBeDisabled();

  await browserPage
    .getByRole("button", { name: "グラフ", exact: true })
    .click();
  const restoredEdgeRows = browserPage
    .getByRole("list", { name: "関連" })
    .getByRole("listitem");
  await expect(restoredEdgeRows).toHaveCount(
    importSnapshotsTestData[0].edges.length,
  );
  await browserPage.getByRole("tab", { name: "グループ", exact: true }).click();
  const restoredGroupRows = browserPage
    .getByRole("list", { name: "グループ" })
    .getByRole("listitem");
  await expect(restoredGroupRows).toHaveCount(
    importSnapshotsTestData[0].groups.length,
  );
});

test("対象import snapshotがない場合も既存current stateを維持して不足を表示する", async ({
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
  // UI上の既存stateとrepository上の保存内容を、import操作の前後で同じhelperから比較する。
  const expectedCategoryNames = new Map<string, string>([
    ["cat-title", "title"],
    ["cat-main-text", "main_text"],
    ["cat-photo", "photo"],
    ["cat-illustration", "illustration"],
  ]);
  const expectExistingRevision = async (): Promise<void> => {
    await expect(boxList.getByRole("button")).toHaveCount(
      annotationBoxesTestData.length,
    );
    for (const box of annotationBoxesTestData) {
      const preservedBox = boxButtonById({
        browserPage,
        boxId: box.boxId,
      });
      await expectBoxGeometry({
        box: preservedBox,
        expected: {
          widthPercent: (box.xyxyNormalized[2] - box.xyxyNormalized[0]) * 100,
          heightPercent: (box.xyxyNormalized[3] - box.xyxyNormalized[1]) * 100,
          x1: box.xyxyNormalized[0],
          y1: box.xyxyNormalized[1],
          x2: box.xyxyNormalized[2],
          y2: box.xyxyNormalized[3],
        },
      });
      if (box.text !== null) await expect(preservedBox).toContainText(box.text);
      const categoryLabel =
        box.categoryIds.length === 0
          ? "未分類"
          : box.categoryIds.length > 1
            ? "複合"
            : expectedCategoryNames.get(box.categoryIds[0] ?? "");
      expect(categoryLabel).toBeDefined();
      await expect(preservedBox).toContainText(categoryLabel ?? "");
    }
  };
  await expectExistingRevision();
  const { taskId, taskPageId } = await annotationPageIds(browserPage);
  const expectedStateVersion = readCurrentPageDocument(
    taskId,
    taskPageId,
  ).stateVersion;
  const expectStoredState = (): void => {
    expect(readCurrentPageDocument(taskId, taskPageId)).toMatchObject({
      stateVersion: expectedStateVersion,
      boxes: canonicalBoxes(annotationBoxesTestData),
      groups: [],
      edges: [],
    });
  };
  expectStoredState();
  let annotationPostCount = 0;
  browserPage.on("request", (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname.endsWith("/annotations")
    ) {
      annotationPostCount += 1;
    }
  });

  // 候補がなければimport操作を隠す。直接URLで指定された場合も保存済み状態を保つ。
  await expect(
    browserPage.getByRole("combobox", { name: "ロード元" }),
  ).toHaveCount(0);
  await expect(
    browserPage.getByRole("button", { name: "import を読み込む" }),
  ).toHaveCount(0);
  const missingImportUrl = new URL(browserPage.url());
  missingImportUrl.searchParams.set("importSourceId", importSourceTestData.id);
  missingImportUrl.searchParams.set("loadImport", "1");
  await browserPage.goto(missingImportUrl.href);
  await expect(browserPage).toHaveURL((url) =>
    url.searchParams.has("loadImport"),
  );
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await expect(
    browserPage.getByText(
      "選択したロード元にはこのページの候補 JSON がありません。",
      { exact: true },
    ),
  ).toBeVisible();

  // 不足時はimport編集を開始せず、既存current stateの全矩形をcleanなまま維持する。
  const importSaveDialog = browserPage.getByRole("dialog").filter({
    has: browserPage.getByRole("heading", {
      name: "候補を作業ページに保存しますか？",
    }),
  });
  await expect(importSaveDialog).not.toBeVisible();
  await expect(
    browserPage.getByRole("button", { name: "保存", exact: true }),
  ).toBeDisabled();
  await expectExistingRevision();
  expect(annotationPostCount).toBe(0);
  expectStoredState();

  // reloadしても不足メッセージと保存済みcurrent stateが変わらない。
  await browserPage.reload();
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await expect(
    browserPage.getByText(
      "選択したロード元にはこのページの候補 JSON がありません。",
      { exact: true },
    ),
  ).toBeVisible();
  await expectExistingRevision();
  await expect(importSaveDialog).not.toBeVisible();
  await expect(
    browserPage.getByRole("button", { name: "保存", exact: true }),
  ).toBeDisabled();
  expect(annotationPostCount).toBe(0);
  expectStoredState();
});

test("同じロード元で遷移すると未保存ページの候補だけ確認なしで自動保存する", async ({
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
  const boxList = browserPage.getByRole("list", { name: "矩形" });
  const importSaveDialog = browserPage.getByRole("dialog").filter({
    has: browserPage.getByRole("heading", {
      name: "候補を作業ページに保存しますか？",
    }),
  });
  const { taskId } = await annotationPageIds(browserPage);
  // 新たに保存する3ページ目以外では、保存済みの矩形とgraphを維持する。
  const expectPageState = (thirdPageSaved = false): void => {
    const pageState = readTaskPageSaveState(taskId);
    expect(
      pageState.map(({ fileName, saved }) => ({
        fileName,
        saved,
      })),
    ).toEqual(
      documentTestData.pageFileNames.map((fileName, index) => ({
        fileName,
        saved:
          index < savedAnnotationsTestData.length ||
          (index === 2 && thirdPageSaved),
      })),
    );
    for (const [index, savedAnnotation] of savedAnnotationsTestData.entries()) {
      const savedPage = pageState[index];
      if (savedPage === undefined)
        throw new Error("Saved annotation task page was not found.");
      expect(
        readCurrentPageDocument(taskId, savedPage.taskPageId),
      ).toMatchObject({
        boxes: canonicalBoxes(savedAnnotation.boxes),
        groups: savedAnnotation.groups,
        edges: savedAnnotation.edges,
      });
    }
  };
  expectPageState();
  let annotationPostCount = 0;
  browserPage.on("request", (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname.endsWith("/annotations")
    ) {
      annotationPostCount += 1;
    }
  });

  // queryの引継ぎ自体が連続遷移の仕様なので、同じbrowser session内の依存stepとして検証する。
  await test.step("保存済みの起点ページでは既存current stateを表示する", async () => {
    const savedPageWithSource = new URL(browserPage.url());
    savedPageWithSource.searchParams.set(
      "importSourceId",
      importSourceTestData.id,
    );
    savedPageWithSource.searchParams.delete("loadImport");
    await browserPage.goto(savedPageWithSource.href);
    await expect(stage).toHaveAttribute("aria-busy", "false");
    await expect(boxList.getByRole("button")).toHaveCount(
      annotationBoxesTestData.length,
    );
    await expect(
      boxList.getByText("Fixture title", { exact: true }),
    ).toBeVisible();
    await expect(importSaveDialog).not.toBeVisible();
    await expect(
      browserPage.getByRole("button", { name: "保存", exact: true }),
    ).toBeDisabled();
  });

  await test.step("保存済みページ間ではcurrent stateを上書きしない", async () => {
    await browserPage.keyboard.press("Control+ArrowRight");
    await expect(
      browserPage.getByText(documentTestData.pageFileNames[1], { exact: true }),
    ).toBeVisible();
    await expect(stage).toHaveAttribute("aria-busy", "false");
    await expect(boxList.getByRole("button")).toHaveCount(
      annotationBoxesTestData.length,
    );
    await expect(
      boxList.getByText("Fixture title", { exact: true }),
    ).toBeVisible();
    const currentUrl = new URL(browserPage.url());
    expect(currentUrl.searchParams.get("importSourceId")).toBe(
      importSourceTestData.id,
    );
    expect(currentUrl.searchParams.has("loadImport")).toBe(false);
    await expect(importSaveDialog).not.toBeVisible();
  });

  let savedPageUrl = "";
  let savedPageState: ReturnType<typeof readCurrentPageDocument> | null = null;
  await test.step("未保存ページの候補を確認なしで自動保存する", async () => {
    const saveResponse = browserPage.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname.endsWith("/annotations"),
    );
    await browserPage.keyboard.press("Control+ArrowRight");
    await expect(
      browserPage.getByText(documentTestData.pageFileNames[2], { exact: true }),
    ).toBeVisible();
    await expect(stage).toHaveAttribute("aria-busy", "false");
    const autoImportSnapshot = importSnapshotsTestData[1];
    await expect(boxList.getByRole("button")).toHaveCount(
      autoImportSnapshot.boxes.length,
    );
    await expect(
      boxList.getByText(autoImportSnapshot.boxes[0].text, { exact: true }),
    ).toBeVisible();
    const currentUrl = new URL(browserPage.url());
    expect(currentUrl.searchParams.get("importSourceId")).toBe(
      importSourceTestData.id,
    );
    expect(currentUrl.searchParams.has("loadImport")).toBe(false);
    expect((await saveResponse).status()).toBe(200);
    await expect(importSaveDialog).not.toBeVisible();
    await expect(
      browserPage.getByRole("button", { name: "保存", exact: true }),
    ).toBeDisabled();
    await expect(
      browserPage.getByText("snapshot を取り込みました。", { exact: true }),
    ).toBeVisible();
    expect(annotationPostCount).toBe(1);
    expectPageState(true);
    const { taskPageId } = await annotationPageIds(browserPage);
    savedPageState = readCurrentPageDocument(taskId, taskPageId);
    expect(savedPageState).toMatchObject({
      boxes: canonicalBoxes([...autoImportSnapshot.boxes]),
      groups: [],
      edges: [],
    });
    savedPageUrl = browserPage.url();
  });

  await test.step("履歴で戻ったときと再読み込みでは候補を再保存しない", async () => {
    await browserPage.keyboard.press("Control+ArrowLeft");
    await expect(stage).toHaveAccessibleName(
      `${documentTestData.folderName}/${documentTestData.pageFileNames[1]}`,
    );
    await expect(stage).toHaveAttribute("aria-busy", "false");
    await browserPage.goBack();
    await expect(browserPage).toHaveURL(savedPageUrl);
    await expect(stage).toHaveAccessibleName(
      `${documentTestData.folderName}/${documentTestData.pageFileNames[2]}`,
    );
    await expect(stage).toHaveAttribute("aria-busy", "false");
    await expect(
      browserPage.getByRole("button", { name: "保存", exact: true }),
    ).toBeDisabled();
    await browserPage.reload();
    await expect(stage).toHaveAttribute("aria-busy", "false");
    await expect(
      browserPage.getByRole("button", { name: "保存", exact: true }),
    ).toBeDisabled();
    await expect(importSaveDialog).not.toBeVisible();
    const { taskPageId } = await annotationPageIds(browserPage);
    expect(readCurrentPageDocument(taskId, taskPageId)).toEqual(savedPageState);
    expect(annotationPostCount).toBe(1);
    expectPageState(true);
  });

  await test.step("候補ファイルがない未保存ページは自動保存しない", async () => {
    await browserPage.keyboard.press("Control+ArrowRight");
    await expect(stage).toHaveAccessibleName(
      `${documentTestData.folderName}/${documentTestData.pageFileNames[3]}`,
    );
    await expect(stage).toHaveAttribute("aria-busy", "false");
    await expect(
      browserPage.getByText(
        "選択したロード元にはこのページの候補 JSON がありません。",
        { exact: true },
      ),
    ).toBeVisible();
    expect(annotationPostCount).toBe(1);
    expectPageState(true);
  });
});

test("未保存ページの候補の自動保存が通信に失敗しても候補を保持して再試行できる", async ({
  page,
}) => {
  await openDocumentTaskPage({
    browserPage: page,
    documentTitle: documentTestData.title,
  });
  const stage = await openDocumentAnnotationPage({
    browserPage: page,
    pageFileName: documentTestData.pageFileNames[2],
  });
  const { taskId, taskPageId } = await annotationPageIds(page);
  const before = readCurrentPageDocument(taskId, taskPageId);
  await page.route("**/annotations", (route) => route.abort("failed"), {
    times: 1,
  });
  await page
    .getByRole("combobox", { name: "ロード元", exact: true })
    .selectOption(importSourceTestData.id);
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await expect(
    page.getByRole("dialog").filter({
      has: page.getByRole("heading", {
        name: "候補を作業ページに保存しますか？",
      }),
    }),
  ).not.toBeVisible();
  await expect(
    page.getByText("候補を作業ページへ保存できませんでした。", { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("list", { name: "矩形" })).toContainText(
    "Imported page three",
  );
  expect(readCurrentPageDocument(taskId, taskPageId)).toEqual(before);
  expect(
    readTaskPageSaveState(taskId).find(
      (savedPage) => savedPage.taskPageId === taskPageId,
    )?.saved,
  ).toBe(false);

  const response = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname.endsWith("/annotations"),
  );
  await page.getByRole("button", { name: "保存", exact: true }).click();
  expect((await response).status()).toBe(200);
  await expect(
    page.getByRole("button", { name: "保存", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByText("候補を作業ページへ保存できませんでした。", { exact: true }),
  ).not.toBeVisible();
  expect(readCurrentPageDocument(taskId, taskPageId).boxes).toEqual(
    canonicalBoxes([...importSnapshotsTestData[1].boxes]),
  );
});

test("未保存ページでもプレビューでは候補を自動保存しない", async ({ page }) => {
  await openDocumentTaskPage({
    browserPage: page,
    documentTitle: documentTestData.title,
  });
  const stage = await openDocumentAnnotationPage({
    browserPage: page,
    pageFileName: documentTestData.pageFileNames[2],
  });
  const { taskId, taskPageId } = await annotationPageIds(page);
  const before = readCurrentPageDocument(taskId, taskPageId);
  let annotationPosts = 0;
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname.endsWith("/annotations")
    )
      annotationPosts += 1;
  });
  await page.getByRole("checkbox", { name: "プレビュー", exact: true }).check();
  await page
    .getByRole("combobox", { name: "ロード元", exact: true })
    .selectOption(importSourceTestData.id);
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await expect(page.getByRole("list", { name: "矩形" })).toContainText(
    "Imported page three",
  );
  await expect(
    page.getByRole("button", { name: "保存", exact: true }),
  ).toHaveCount(0);
  expect(readCurrentPageDocument(taskId, taskPageId)).toEqual(before);
  expect(annotationPosts).toBe(0);
});
