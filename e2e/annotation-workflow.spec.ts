import { basePath } from "../src/lib/server/base-path.js";
import { expect, test } from "./fixtures/playwright-test";
import { annotationBoxesTestData, annotationEdgesTestData } from "./fixtures/annotations";
import { authenticationUserTestData } from "./fixtures/authentication";
import { documentTestData } from "./fixtures/document";
import { relationTypesTestData } from "./fixtures/graph-types";
import { importSnapshotsTestData, importSourceTestData } from "./fixtures/imports";
import { boxButtonById, edgeButtonByEndpoints, openDocumentAnnotationPage, openDocumentTaskPage, stageClientPoint } from "./utils/annotation-board";
import { getDatabase } from "../src/lib/server/db";
import { retrieveDocumentByFolder } from "../src/lib/server/repositories/documents";
import { createAnnotationTask, listTaskPages, listTasksForUser, submitTask } from "../src/lib/server/repositories/tasks";
import { readCurrentPageDocument } from "./utils/annotation-state";

test("提出済みのページでは矩形・カテゴリ・graph・保存を編集できない", async ({
  page: browserPage,
}) => {
  // 編集をロックする代表状態を作り、各編集操作が無効であることを確認する。
  const db = getDatabase();
  const task = listTasksForUser(authenticationUserTestData, db).find(
    (candidate) => candidate.documentTitle === documentTestData.title,
  );
  if (task === undefined)
    throw new Error("Playwright annotation task was not found.");
  submitTask(task.id, authenticationUserTestData, db);

  let annotationPostCount = 0;
  const standardDialogs: string[] = [];
  browserPage.on("request", (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname.endsWith("/annotations")
    ) {
      annotationPostCount += 1;
    }
  });
  browserPage.on("dialog", async (dialog) => {
    standardDialogs.push(dialog.type());
    await dialog.dismiss();
  });
  const { stage, boxList } =
    await test.step("矩形とカテゴリを編集できない", async () => {
      await openDocumentTaskPage({
        browserPage,
        documentTitle: documentTestData.title,
      });
      const stage = await openDocumentAnnotationPage({
        browserPage,
        pageFileName: documentTestData.pageFileNames[0],
      });
      const boxList = browserPage.getByRole("list", { name: "矩形" });
      const titleBox = boxButtonById({
        browserPage,
        boxId: annotationBoxesTestData[0].boxId,
      });

      // readonly workflowでは空白double clickで矩形を作成できない。
      const blankPoint = await stageClientPoint({
        stage,
        point: { x: 0.95, y: 0.95 },
      });
      await browserPage.mouse.dblclick(blankPoint.x, blankPoint.y);
      await expect(boxList.getByRole("button")).toHaveCount(
        annotationBoxesTestData.length,
      );

      // 選択はできてもArrow移動・Delete・カテゴリ適用・context menuは利用できない。
      await titleBox.click();
      const text = browserPage.getByRole("textbox", { name: "テキスト", exact: true });
      await expect(text).toHaveValue(annotationBoxesTestData[0].text ?? "");
      await expect(text).not.toBeEditable();
      const titleGeometryBefore = await titleBox.evaluate((element) => ({
        x1: element.getAttribute("data-box-x1-normalized"),
        y1: element.getAttribute("data-box-y1-normalized"),
        x2: element.getAttribute("data-box-x2-normalized"),
        y2: element.getAttribute("data-box-y2-normalized"),
      }));
      await browserPage.keyboard.press("Shift+ArrowRight");
      await expect(titleBox).toHaveAttribute(
        "data-box-x1-normalized",
        titleGeometryBefore.x1 ?? "",
      );
      await expect(titleBox).toHaveAttribute(
        "data-box-y1-normalized",
        titleGeometryBefore.y1 ?? "",
      );
      await expect(titleBox).toHaveAttribute(
        "data-box-x2-normalized",
        titleGeometryBefore.x2 ?? "",
      );
      await expect(titleBox).toHaveAttribute(
        "data-box-y2-normalized",
        titleGeometryBefore.y2 ?? "",
      );
      const titleCenter = await stageClientPoint({
        stage,
        point: { x: 0.5, y: 0.125 },
      });
      await browserPage.mouse.click(titleCenter.x, titleCenter.y, {
        button: "right",
      });
      await expect(browserPage.getByRole("menu")).toHaveCount(0);
      await browserPage.keyboard.press("Delete");
      await expect(boxList.getByRole("button")).toHaveCount(
        annotationBoxesTestData.length,
      );
      await expect(
        browserPage.getByRole("button", { name: "mark", exact: true }),
      ).toHaveCount(0);

      return { stage, boxList };
    });

  await test.step("graphを編集・保存できない", async () => {
    // graph modeでもsource指定と既存edgeの変更・削除ができない。
    await browserPage
      .getByRole("button", { name: "グラフ", exact: true })
      .click();
    await expect(
      browserPage.getByRole("button", { name: "source として選択" }),
    ).toBeDisabled();
    const edgeRows = browserPage
      .getByRole("list", { name: "関連" })
      .getByRole("listitem");
    await expect(edgeRows).toHaveCount(annotationEdgesTestData.length);
    await edgeButtonByEndpoints({
      browserPage,
      source: annotationEdgesTestData[0].source,
      target: annotationEdgesTestData[0].target,
    }).click();
    await expect(
      browserPage.getByRole("checkbox", {
        name: relationTypesTestData[0].name,
      }),
    ).toHaveCount(0);
    await expect(
      browserPage.getByRole("button", { name: "削除", exact: true }),
    ).toHaveCount(0);
    await browserPage.keyboard.press("Delete");
    await expect(edgeRows).toHaveCount(annotationEdgesTestData.length);

    // toolbarとshortcutのどちらからも保存せず、既存current stateを変更しない。
    await expect(
      browserPage.getByRole("button", { name: "保存", exact: true }),
    ).toBeDisabled();
    await browserPage.keyboard.press("Control+S");
    await browserPage.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
    expect(annotationPostCount).toBe(0);
    expect(standardDialogs).toEqual([]);
  });

  await test.step("readonly importを保存確認なしで閲覧する", async () => {
    // 明示importはcleanなreadonly表示として扱い、保存dialogやPOSTを開始しない。
    const lockedImportUrl = new URL(browserPage.url());
    lockedImportUrl.searchParams.set(
      "importSourceId",
      importSourceTestData.id,
    );
    lockedImportUrl.searchParams.set("loadImport", "1");
    await browserPage.goto(lockedImportUrl.href);
    await expect(stage).toHaveAttribute("aria-busy", "false");
    await expect(boxList.getByRole("button")).toHaveCount(
      importSnapshotsTestData[0].boxes.length,
    );
    const importedBoxText = importSnapshotsTestData[0].boxes[0].text;
    if (importedBoxText === null)
      throw new Error("Playwright import fixture box text was not found.");
    await expect(
      boxList.getByText(importedBoxText, {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      browserPage.getByRole("dialog", {
        name: "候補を作業ページに保存しますか？",
      }),
    ).toHaveCount(0);
    await expect(
      browserPage.getByRole("button", { name: "保存", exact: true }),
    ).toBeDisabled();
    await browserPage.keyboard.press("Control+S");
    await browserPage.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
    expect(annotationPostCount).toBe(0);
    expect(standardDialogs).toEqual([]);

    // readonly importからの内部ページ遷移にも未保存確認を出さない。
    await browserPage.keyboard.press("Control+ArrowRight");
    await expect(
      browserPage.getByText(documentTestData.pageFileNames[1], {
        exact: true,
      }),
    ).toBeVisible();
    await expect(stage).toHaveAttribute("aria-busy", "false");
    await expect(browserPage.getByRole("dialog")).toHaveCount(0);
    expect(annotationPostCount).toBe(0);
    expect(standardDialogs).toEqual([]);
  });
});

test("pending taskの初回保存でin_progressと保存済み件数を更新する", async ({
  page: browserPage,
}) => {
  // 初回保存専用のpending taskをrepository経由で追加し、seed済みtaskと状態を分離する。
  const db = getDatabase();
  const document = retrieveDocumentByFolder(documentTestData.folderName, db);
  if (document === null)
    throw new Error("Playwright document fixture was not found.");
  const pendingTaskId = createAnnotationTask(
    {
      documentId: document.id,
      assigneeUserId: authenticationUserTestData.id,
      startPage: 3,
      endPage: 3,
      dueAt: null,
      note: "T18 pending first save",
    },
    { ...authenticationUserTestData, role: "admin" },
    db,
  );
  if (pendingTaskId === null)
    throw new Error("Playwright pending task could not be created.");
  const [pendingTaskPage] = listTaskPages(
    pendingTaskId,
    authenticationUserTestData,
    db,
  );
  if (pendingTaskPage === undefined)
    throw new Error("Playwright pending task page was not found.");
  expect(pendingTaskPage.lastSavedAt).toBeNull();

  // 一覧では初回保存前のpending taskを0 / 1として表示する。
  await browserPage.goto(`${basePath}/tasks`);
  const pendingTaskRow = browserPage
    .getByRole("row")
    .filter({ hasText: documentTestData.title })
    .filter({ hasText: "pending" })
    .filter({ hasText: "0 / 1" });
  await expect(pendingTaskRow).toHaveCount(1);
  await pendingTaskRow.getByRole("link", { name: "開く" }).click();
  const stage = await openDocumentAnnotationPage({
    browserPage,
    pageFileName: documentTestData.pageFileNames[2],
  });

  // 空ページへ矩形を作り、stateVersion 1として初回保存する。
  const center = await stageClientPoint({
    stage,
    point: { x: 0.5, y: 0.5 },
  });
  await browserPage.mouse.dblclick(center.x, center.y);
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
  await expect(saveResponse.json()).resolves.toMatchObject({
    unchanged: false,
    stateVersion: expect.any(Number),
  });
  await expect(
    browserPage.getByRole("status").filter({ hasText: "保存しました。" }),
  ).toBeVisible();

  // 同じtaskがin_progressかつ1 / 1へ更新され、DBのtask/page/current stateも一致する。
  await browserPage.goto(`${basePath}/tasks`);
  const savedTaskRow = browserPage
    .getByRole("row")
    .filter({ hasText: documentTestData.title })
    .filter({ hasText: "in_progress" })
    .filter({ hasText: "1 / 1" });
  await expect(savedTaskRow).toHaveCount(1);
  await expect(
    savedTaskRow.getByRole("button", { name: "提出" }),
  ).toBeVisible();
  const savedTask = listTasksForUser(authenticationUserTestData, db).find(
    (candidate) => candidate.id === pendingTaskId,
  );
  expect(savedTask).toMatchObject({
    workflowStatus: "in_progress",
    lastSavedAt: expect.any(String),
  });
  const [savedTaskPage] = listTaskPages(
    pendingTaskId,
    authenticationUserTestData,
    db,
  );
  expect(savedTaskPage?.lastSavedAt).toEqual(expect.any(String));
  expect(readCurrentPageDocument(pendingTaskId, pendingTaskPage.id)).toMatchObject({
    stateVersion: 1,
    boxes: [expect.objectContaining({ boxId: expect.any(String) })],
  });
});
