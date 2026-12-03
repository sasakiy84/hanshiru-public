import { basePath } from "../src/lib/server/base-path.js";
import { expect, test } from "./fixtures/playwright-test";
import { annotationBoxesTestData } from "./fixtures/annotations";
import { authenticationUserTestData } from "./fixtures/authentication";
import { documentTestData } from "./fixtures/document";
import { relationTypesTestData } from "./fixtures/graph-types";
import { importSourceTestData } from "./fixtures/imports";
import { getDatabase } from "../src/lib/server/db";
import { recordActivityLog } from "../src/lib/server/repositories/activity-logs";
import { listTaskPages, listTasksForUser } from "../src/lib/server/repositories/tasks";
import { retrieveTaskEditorState, retrieveTaskRelations, saveTaskPageState } from "../src/lib/server/repositories/task-state";
import type { AnnotationBox, VlmGraphTypeCandidateRequest, VlmGraphTypeCandidateResponse } from "../src/lib/types/domain";
import { annotationPageIds, boxButtonById, openDocumentAnnotationPage, openDocumentTaskPage, stageClientPoint } from "./utils/annotation-board";

function retryDatabaseRead<T>(read: () => T): T | null {
  try {
    return read();
  } catch (caught) {
    if (caught instanceof Error && caught.message.includes("database is locked"))
      return null;
    throw caught;
  }
}

test("annotation保存とページ遷移を管理画面の行動ログで絞り込める", async ({ page }) => {
  await withAuthenticatedAdmin(async () => {
    // 通常のeditor操作から保存し、hookとnavigation APIの両方がDBへ反映されるまで待つ。
    const stage = await openAnnotation(page, "002.png");
    await createBox(page, stage, { x: 0.57, y: 0.57 });
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await expect(page.getByText("保存しました。")).toBeVisible();

    await expect.poll(() => retryDatabaseRead(() => getDatabase().query<{ count: number }, []>("SELECT COUNT(*) AS count FROM user_activity_logs WHERE event_code = 'annotation.saved'").get()?.count ?? 0)).toBe(1);
    await expect.poll(() => retryDatabaseRead(() => getDatabase().query<{ count: number }, []>("SELECT COUNT(*) AS count FROM user_activity_logs WHERE event_code = 'page.navigated'").get()?.count ?? 0)).toBeGreaterThan(0);

    // 管理画面のnative filterで保存eventとactorを絞り込み、日時入力を確認する。
    await page.goto(`${basePath}/admin/activity-logs`);
    await expect(page.getByRole("heading", { name: "行動ログ" })).toBeVisible();
    await page.getByRole("checkbox", { name: "annotation.saved" }).check();
    await page.getByRole("checkbox", { name: "page.navigated" }).check();
    await page.getByLabel("ユーザー").selectOption(authenticationUserTestData.id);
    await page.getByRole("button", { name: "絞り込み" }).click();
    await expect.poll(() => new URL(page.url()).searchParams.getAll("event")).toEqual(["annotation.saved", "page.navigated"]);
    await expect.poll(() => new URL(page.url()).searchParams.get("user")).toBe(authenticationUserTestData.id);
    const rows = page.getByRole("table", { name: "行動ログ" }).getByRole("row");
    await expect(page.getByRole("table", { name: "行動ログ" })).toContainText("annotation.saved");
    await expect(page.getByRole("table", { name: "行動ログ" })).toContainText("page.navigated");

    await page.getByRole("checkbox", { name: "page.navigated" }).uncheck();
    await page.getByRole("button", { name: "絞り込み" }).click();
    await expect.poll(() => new URL(page.url()).searchParams.getAll("event")).toEqual(["annotation.saved"]);
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1)).toContainText("annotation.saved");
    await expect(rows.nth(1)).toContainText(authenticationUserTestData.displayName);
    const savedAt = retryDatabaseRead(() => getDatabase().query<{ created_at: string }, []>("SELECT created_at FROM user_activity_logs WHERE event_code = 'annotation.saved'").get()?.created_at ?? null);
    if (savedAt === null) throw new Error("annotation save activity was not found");
    const savedMinute = savedAt.slice(0, 16);
    await page.getByLabel("開始日時").fill(savedMinute);
    await page.getByLabel("終了日時").fill(savedMinute);
    await page.getByRole("button", { name: "絞り込み" }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("from")).toBe(savedMinute);
    await expect(rows).toHaveCount(2);

    await page.getByLabel("開始日時").fill("2099-01-01T00:00");
    await page.getByLabel("終了日時").fill("2099-01-01T00:00");
    await page.getByRole("button", { name: "絞り込み" }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("from")).toBe("2099-01-01T00:00");
    await expect(page.getByText("条件に一致する行動ログはありません。")).toBeVisible();
  });
});

test("行動ログのページネーションはイベントとユーザーのfilterを保持する", async ({ page }) => {
  await withAuthenticatedAdmin(async () => {
    // 50件境界を越える同一eventを準備し、管理画面自身への遷移は追加ログにならない状態にする。
    for (let index = 0; index < 51; index += 1) {
      recordActivityLog(authenticationUserTestData, {
        eventCode: "page.navigated",
        httpMethod: null,
        routeId: null,
        path: `/tasks/${index}`,
        sourcePath: "/tasks",
        createdAt: "2026-08-03T12:34:00.000Z"
      }, getDatabase());
    }
    recordActivityLog(authenticationUserTestData, {
      eventCode: "page.navigated",
      httpMethod: null,
      routeId: null,
      path: "/documents/%E6%96%87%E6%9B%B81",
      sourcePath: "/documents",
      createdAt: "2026-08-03T12:35:00.000Z"
    }, getDatabase());

    await page.goto(`${basePath}/admin/activity-logs?event=page.navigated&user=${encodeURIComponent(authenticationUserTestData.id)}`);
    const table = page.getByRole("table", { name: "行動ログ" });
    await expect(table.getByRole("row")).toHaveCount(51);
    await expect(table).toContainText("/documents/文書1");
    const nextPage = page.getByRole("link", { name: "次", exact: true });
    await expect(nextPage).toHaveAttribute("href", new RegExp(`event=page\\.navigated.*user=${authenticationUserTestData.id}.*page=2`));
    await nextPage.click();
    await expect(page).toHaveURL(/event=page\.navigated.*page=2/);
    await expect(table.getByRole("row")).toHaveCount(3);
    await expect(page.getByRole("checkbox", { name: "page.navigated" })).toBeChecked();
    await expect(page.getByLabel("ユーザー")).toHaveValue(authenticationUserTestData.id);
  });
});

test("未認証ではlogin以外のpageを表示できない", async ({ browser }, testInfo) => {
  const baseURL = testInfo.project.use.baseURL;
  if (typeof baseURL !== "string") throw new Error("Playwright baseURL is required");
  const context = await browser.newContext({
    baseURL,
    locale: "ja-JP",
    storageState: { cookies: [], origins: [] },
  });
  try {
    const anonymousPage = await context.newPage();
    await anonymousPage.goto(`${basePath}/login`);
    await expect(anonymousPage.getByLabel("ログイン ID")).toBeVisible();

    const imageResponse = await context.request.get(
      `${basePath}/media/documents/${encodeURIComponent(documentTestData.folderName)}/003.png`,
    );
    expect(imageResponse.status()).toBe(401);
    expect(await imageResponse.body()).toHaveLength(0);

    // Login画面からのclient-side navigationでもroot pageを表示せず、loginへ戻す。
    await anonymousPage.getByRole("link", { name: "Hanshiru" }).click();
    await expect(anonymousPage).toHaveURL(/\/login$/);

    await anonymousPage.goto(`${basePath}/documents/${encodeURIComponent(documentTestData.folderName)}/003.png`);
    await expect(anonymousPage).toHaveURL(/\/login$/);
    await expect(anonymousPage.getByLabel("ログイン ID")).toBeVisible();
  } finally {
    await context.close();
  }
});

test("表示内容の選択だけでプレビューを切り替え、候補のないページでは選択欄を隠す", async ({ page }) => {
  const hydrationErrors: string[] = [];
  page.on("pageerror", (error) => {
    if (/hydrate|HierarchyRequestError/i.test(error.message)) hydrationErrors.push(error.message);
  });
  page.on("console", (message) => {
    if (
      ["warning", "error"].includes(message.type()) &&
      /hydrate|HierarchyRequestError/i.test(message.text())
    ) {
      hydrationErrors.push(message.text());
    }
  });

  await page.goto(`${basePath}/documents/${encodeURIComponent(documentTestData.folderName)}/003.png`);
  const stage = page.locator('[role="img"][aria-busy]');
  await expect(stage).toHaveAttribute("aria-label", `${documentTestData.folderName}/003.png`);
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await expect(page.getByRole("button", { name: "保存", exact: true })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: "プレビュー" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "プレビュー", exact: true })).toHaveCount(0);
  const picker = page.getByRole("combobox", { name: "表示内容", exact: true });
  await picker.focus();
  await picker.selectOption(`import-source:${importSourceTestData.id}`);
  await expect(page.getByRole("list", { name: "矩形" })).toContainText("Imported page three");
  await expect(picker).toBeFocused();
  await picker.selectOption("");
  await expect(page.getByRole("list", { name: "矩形" }).getByRole("listitem")).toHaveCount(0);
  expect(new URL(page.url()).searchParams.get("target")).toBe("");
  await picker.selectOption(`import-source:${importSourceTestData.id}`);
  await expect(page.getByRole("list", { name: "矩形" })).toContainText("Imported page three");
  await page.getByRole("button", { name: "次", exact: true }).click();
  await expect(page).toHaveURL(/\/documents\/playwright-fixture-book\/004\.png\?target=/);
  expect(new URL(page.url()).searchParams.get("target")).toBe(`import-source:${importSourceTestData.id}`);
  await expect(stage).toHaveAttribute("aria-label", `${documentTestData.folderName}/004.png`);
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await expect(picker).toHaveCount(0);
  await expect(page.getByRole("list", { name: "矩形" }).getByRole("listitem")).toHaveCount(0);
  await page.getByRole("button", { name: "前", exact: true }).click();
  await expect(page.getByRole("list", { name: "矩形" })).toContainText("Imported page three");
  expect(hydrationErrors).toEqual([]);
});

test("保存済みプレビューを同じタスクの前後ページへ引き継ぎ、ブラウザ保存が無効でもURLから復元できる", async ({ page }) => {
  await page.addInitScript(() => {
    const originalGet = Storage.prototype.getItem;
    const originalSet = Storage.prototype.setItem;
    const originalRemove = Storage.prototype.removeItem;
    Storage.prototype.getItem = function (key: string): string | null {
      if (key.startsWith("hanshiru.documents.previewTarget.")) throw new DOMException("Storage unavailable", "SecurityError");
      return originalGet.call(this, key);
    };
    Storage.prototype.setItem = function (key: string, value: string): void {
      if (key.startsWith("hanshiru.documents.previewTarget.")) throw new DOMException("Storage unavailable", "SecurityError");
      originalSet.call(this, key, value);
    };
    Storage.prototype.removeItem = function (key: string): void {
      if (key.startsWith("hanshiru.documents.previewTarget.")) throw new DOMException("Storage unavailable", "SecurityError");
      originalRemove.call(this, key);
    };
  });
  const task = listTasksForUser(authenticationUserTestData, getDatabase())[0];
  if (task === undefined) throw new Error("Expected a fixture task.");
  const taskPages = listTaskPages(task.id, authenticationUserTestData, getDatabase());
  const firstPage = taskPages[0];
  const secondPage = taskPages[1];
  if (firstPage === undefined || secondPage === undefined) throw new Error("Expected two saved fixture pages.");
  const documentUrl = `${basePath}/documents/${encodeURIComponent(documentTestData.folderName)}`;
  await page.goto(`${documentUrl}/001.png`);
  const stage = page.locator('[role="img"][aria-busy]');
  await expect(stage).toHaveAttribute("aria-busy", "false");
  const picker = page.getByRole("combobox", { name: "表示内容", exact: true });
  await picker.selectOption(`task-page:${firstPage.id}`);
  await expect.poll(() => new URL(page.url()).searchParams.get("target")).toBe(`task:${task.id}`);
  await expect(page.getByRole("list", { name: "矩形" })).toContainText("Fixture title");

  // ページ固有のIDを付け替え、同じタスクの保存済み注釈を表示する。
  await page.getByRole("button", { name: "次", exact: true }).click();
  await expect(stage).toHaveAttribute("aria-label", `${documentTestData.folderName}/002.png`);
  await expect(picker).toHaveValue(`task-page:${secondPage.id}`);
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await expect(page.getByRole("list", { name: "矩形" })).toContainText("Fixture title");
  await page.reload();
  await expect(picker).toHaveValue(`task-page:${secondPage.id}`);
  await expect(stage).toHaveAttribute("aria-busy", "false");

  // 未保存ページで別の候補へ切り替えず、元のページへ戻れば同じタスクを復元する。
  await page.getByRole("button", { name: "次", exact: true }).click();
  await expect(stage).toHaveAttribute("aria-label", `${documentTestData.folderName}/003.png`);
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await expect(picker).toHaveValue("");
  await expect(page.getByRole("list", { name: "矩形" }).getByRole("listitem")).toHaveCount(0);
  expect(new URL(page.url()).searchParams.get("target")).toBe(`task:${task.id}`);
  await page.getByRole("button", { name: "前", exact: true }).click();
  await expect(picker).toHaveValue(`task-page:${secondPage.id}`);
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await page.getByRole("button", { name: "前", exact: true }).focus();
  await page.keyboard.press("Control+ArrowLeft");
  await expect(stage).toHaveAttribute("aria-label", `${documentTestData.folderName}/001.png`);
  await expect(picker).toHaveValue(`task-page:${firstPage.id}`);
  await expect(stage).toHaveAttribute("aria-busy", "false");
});

test("task pageの前後ボタンはimport preview状態を保って移動する", async ({ page }) => {
  await openDocumentTaskPage({
    browserPage: page,
    documentTitle: documentTestData.title,
  });
  const stage = await openDocumentAnnotationPage({
    browserPage: page,
    pageFileName: "002.png",
  });
  const previewUrl = new URL(page.url());
  previewUrl.searchParams.set("importSourceId", importSourceTestData.id);
  previewUrl.searchParams.set("previewImport", "1");
  await page.goto(previewUrl.toString());
  await expect(stage).toHaveAttribute("aria-busy", "false");

  await page.getByRole("button", { name: "次", exact: true }).click();
  await expect(page.getByText("003.png", { exact: true })).toBeVisible();
  let currentUrl = new URL(page.url());
  expect(currentUrl.searchParams.get("importSourceId")).toBe(importSourceTestData.id);
  expect(currentUrl.searchParams.get("previewImport")).toBe("1");

  await page.getByRole("button", { name: "前", exact: true }).click();
  await expect(page.getByText("002.png", { exact: true })).toBeVisible();
  currentUrl = new URL(page.url());
  expect(currentUrl.searchParams.get("importSourceId")).toBe(importSourceTestData.id);
  expect(currentUrl.searchParams.get("previewImport")).toBe("1");
});

test("box作成をundo/redoし、保存後のページ遷移で履歴を破棄する", async ({ page }) => {
  const stage = await openAnnotation(page, "002.png");
  const beforeCount = annotationBoxesTestData.length;
  await createBox(page, stage, { x: 0.5, y: 0.5 });
  await expect(page.getByRole("list", { name: "矩形" }).getByRole("listitem")).toHaveCount(beforeCount + 1);

  await page.getByRole("button", { name: "元に戻す" }).click();
  await expect(page.getByRole("list", { name: "矩形" }).getByRole("listitem")).toHaveCount(beforeCount);
  await page.getByRole("button", { name: "やり直す" }).click();
  await expect(page.getByRole("list", { name: "矩形" }).getByRole("listitem")).toHaveCount(beforeCount + 1);
  await page.keyboard.press("Control+z");
  await expect(page.getByRole("list", { name: "矩形" }).getByRole("listitem")).toHaveCount(beforeCount);
  await page.keyboard.press("Control+y");
  await expect(page.getByRole("list", { name: "矩形" }).getByRole("listitem")).toHaveCount(beforeCount + 1);

  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByText("保存しました。")).toBeVisible();
  await page.keyboard.press("Control+ArrowRight");
  await expect(page).toHaveURL(/\/annotate\/[^/]+\/[^/?]+/);
  await expect(page.getByText("003.png", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "元に戻す" })).toBeDisabled();
});

test("保存後にundoするとdirtyへ戻り再保存できる", async ({ page }) => {
  const stage = await openAnnotation(page, "002.png");
  await createBox(page, stage, { x: 0.48, y: 0.48 });
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByText("保存しました。")).toBeVisible();
  await page.getByRole("button", { name: "元に戻す" }).click();
  await expect(page.getByRole("button", { name: "保存", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByText("保存しました。")).toBeVisible();
});

test("保存応答待ちの追加入力を次のcurrent stateとして自動保存する", async ({ page }) => {
  let releaseFirstSave: () => void = () => {};
  const firstSaveGate = new Promise<void>((resolve) => {
    releaseFirstSave = resolve;
  });
  let saveRequestCount = 0;
  await page.route(/\/api\/tasks\/[^/]+\/pages\/[^/]+\/annotations$/, async (route) => {
    if (route.request().method() === "POST") {
      saveRequestCount += 1;
      if (saveRequestCount === 1) await firstSaveGate;
    }
    await route.continue();
  });
  const stage = await openAnnotation(page, "002.png");
  const { taskId, taskPageId } = await annotationPageIds(page);
  await createBox(page, stage, { x: 0.48, y: 0.48 });
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect.poll(() => saveRequestCount).toBe(1);
  await createBox(page, stage, { x: 0.58, y: 0.58 });
  releaseFirstSave();

  await expect.poll(() => saveRequestCount).toBe(2);
  await expect.poll(() => retrieveTaskEditorState(taskId, taskPageId, authenticationUserTestData, getDatabase()).page.boxes.length).toBe(annotationBoxesTestData.length + 2);
  await expect(page.getByRole("button", { name: "保存", exact: true })).toBeDisabled();
});

test("cross-page Relationを作成し、node削除cascadeを一度のundoで戻す", async ({ page }) => {
  const vlmRequests: VlmGraphTypeCandidateRequest[] = [];
  await page.route(
    "**/api/tasks/*/pages/*/vlm/graph-type-candidates",
    async (route) => {
      const request = route.request().postDataJSON() as VlmGraphTypeCandidateRequest;
      vlmRequests.push(request);
      const relationId = request.target.kind === "crossPageRelation"
        ? request.target.relationId
        : "unexpected";
      const response: VlmGraphTypeCandidateResponse = {
        candidate: {
          typeIds: [],
          typeName: "typeなし",
          confidence: 0.79,
          reason: "合成した2ページではtypeなしが適切です。",
          rawText: '{"typeIds":[]}',
        },
        promptPreview: {
          imageDataUrl: "data:image/png;base64,aW1hZ2U=",
          systemPrompt: "Choose a graph type.",
          userPrompt: "Classify the cross-page relation.",
          target: {
            kind: "crossPageRelation",
            relationId,
            sourceNode: {
              nodeType: "box",
              boxId: "fixture-title",
              label: "source",
              xyxyInCrop: [10, 20, 100, 120],
              text: "Fixture title",
              categoryNames: ["title"],
              taskPageId: "remote-page",
              pageLabel: "P1 — 001.png",
            },
            targetNode: {
              nodeType: "box",
              boxId: "box-small",
              label: "target",
              xyxyInCrop: [140, 20, 220, 120],
              text: "Small",
              categoryNames: [],
              taskPageId: "current-page",
              pageLabel: "P2 — 002.png",
            },
          },
          typeOptions: relationTypesTestData.map((type) => ({
            id: type.id,
            name: type.name,
            descriptionMarkdown: type.descriptionMarkdown,
          })),
        },
      };
      await route.fulfill({ status: 200, json: response });
    },
  );
  const stage = await openAnnotation(page, "002.png");
  const { taskId, taskPageId } = await annotationPageIds(page);
  await page.getByRole("button", { name: "グラフ" }).click();
  await boxButtonById({ browserPage: page, boxId: "box-small" }).click();
  const markSourceButton = page.getByRole("button", {
    name: "source として選択",
  });
  const addCrossPageRelationButton = page.getByRole("button", {
    name: "別ページへの関連を追加",
  });
  const [markSourceBox, addRelationBox] = await Promise.all([
    markSourceButton.boundingBox(),
    addCrossPageRelationButton.boundingBox(),
  ]);
  expect(markSourceBox).not.toBeNull();
  expect(addRelationBox).not.toBeNull();
  expect(
    addRelationBox!.y - (markSourceBox!.y + markSourceBox!.height),
  ).toBeGreaterThanOrEqual(8);
  await markSourceButton.click();
  await addCrossPageRelationButton.click();
  const dialog = page.getByRole("dialog", { name: "別ページへの関連を追加" });
  const pageOneCard = dialog.getByRole("button", {
    name: /P1 — 001\.png, 矩形 4件/,
  });
  const emptyPageCard = dialog.getByRole("button", {
    name: /P3 — 003\.png, 矩形 0件/,
  });
  await expect(pageOneCard.getByRole("img")).toBeVisible();
  await expect(emptyPageCard.getByRole("img")).toBeVisible();
  await expect(emptyPageCard).toBeDisabled();
  await pageOneCard.click();
  const pageOverview = dialog.getByRole("region", { name: "ページ全体" });
  await expect(pageOverview.getByRole("img", { name: "001.png" })).toBeVisible();
  const titleBoxPreview = pageOverview.getByRole("button", {
    name: /対象ノード: Fixture title\. カテゴリ: title/,
  });
  await titleBoxPreview.hover();
  await expect(titleBoxPreview.getByText("title", { exact: true })).toBeVisible();
  await titleBoxPreview.focus();
  await expect(titleBoxPreview.getByText("title", { exact: true })).toBeVisible();
  const target = dialog.getByRole("radio", { name: /box: Fixture title/ });
  await expect(target).toBeVisible();
  await expect(
    target
      .locator("xpath=ancestor::label")
      .getByText("カテゴリ: title", { exact: true }),
  ).toBeVisible();
  await expect(target.locator("xpath=ancestor::label").getByRole("img", { name: /box: Fixture title/ })).toBeVisible();
  const groupTarget = dialog.getByRole("radio", { name: /group: group-section/ });
  await expect(groupTarget).toBeVisible();
  await expect(groupTarget.locator("xpath=ancestor::label").getByRole("img", { name: /group: group-section/ })).toBeVisible();
  await dialog.getByRole("button", { name: "閉じる" }).focus();
  await page.keyboard.press("Delete");
  await expect(dialog).toBeVisible();
  await expect(boxButtonById({ browserPage: page, boxId: "box-small" })).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(addCrossPageRelationButton).toBeFocused();

  await addCrossPageRelationButton.click();
  await dialog
    .getByRole("button", { name: /P1 — 001\.png, 矩形 4件/ })
    .click();
  await expect(target).toBeVisible();
  await target.check();
  await dialog.getByRole("radio", { name: "対象 → 現在" }).check();
  await dialog.getByRole("checkbox", { name: relationTypesTestData[0].name }).check();
  await dialog.getByRole("button", { name: "関連を追加" }).click();
  await expect(stage).toHaveAttribute("data-cross-page-relation-badge-count", "1");
  const crossPageRelationItem = page.getByRole("list", { name: "ページ跨ぎ関連" }).getByRole("listitem");
  await expect(crossPageRelationItem).toHaveCount(1);
  await expect(crossPageRelationItem.getByRole("img")).toHaveCount(2);
  await expect(crossPageRelationItem.locator(".cross-relation-item")).toHaveCSS("border-top-style", "solid");
  await expect(crossPageRelationItem.getByRole("button", { name: "P1", exact: true })).toHaveCount(0);
  const [editActionBox, deleteActionBox] = await Promise.all([
    crossPageRelationItem.getByRole("button", { name: "関連を編集" }).boundingBox(),
    crossPageRelationItem.getByRole("button", { name: "削除" }).boundingBox(),
  ]);
  expect(editActionBox).not.toBeNull();
  expect(deleteActionBox).not.toBeNull();
  expect(Math.abs(editActionBox!.y - deleteActionBox!.y)).toBeLessThanOrEqual(1);
  expect(editActionBox!.x + editActionBox!.width).toBeLessThanOrEqual(deleteActionBox!.x);
  const crossPageVlmPanel = crossPageRelationItem.getByRole("region", {
    name: "VLM type 候補",
  });
  const crossPageVlmButton = crossPageVlmPanel.getByRole("button", {
    name: "VLM で type 候補を取得",
  });
  await expect(crossPageVlmButton).toBeDisabled();
  await expect(crossPageVlmPanel).toContainText(
    "VLM 候補を取得する前に変更を保存してください。",
  );
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect.poll(() => retryDatabaseRead(() => retrieveTaskRelations(taskId, getDatabase()).filter((relation) => relation.source.taskPageId !== relation.target.taskPageId).length)).toBe(1);
  await expect.poll(() => retryDatabaseRead(() => retrieveTaskRelations(taskId, getDatabase()).find((relation) => relation.source.taskPageId !== relation.target.taskPageId)?.target.taskPageId)).toBe(taskPageId);

  await expect(crossPageVlmButton).toBeEnabled();
  await crossPageVlmButton.click();
  await expect.poll(() => vlmRequests.length).toBe(1);
  expect(vlmRequests[0]).toMatchObject({
    target: {
      kind: "crossPageRelation",
      relationId: expect.any(String),
    },
    stateVersion: expect.any(Number),
  });
  expect(vlmRequests[0]).not.toHaveProperty("boxes");
  const crossPageVlmResult = crossPageVlmPanel
    .getByRole("status")
    .filter({ hasText: "合成した2ページではtypeなしが適切です。" });
  await expect(crossPageVlmResult).toContainText("typeなし");
  await expect(crossPageVlmResult).toContainText("79%");
  await crossPageVlmResult
    .getByRole("button", { name: "（詳細を表示）" })
    .click();
  const promptDialog = page.getByRole("dialog", { name: "Prompt preview" });
  await expect(promptDialog.getByRole("img", { name: "Crop 画像" })).toBeVisible();
  await promptDialog.getByRole("button", { name: "閉じる" }).click();
  await crossPageVlmResult.getByRole("button", { name: "候補を適用" }).click();
  await expect(crossPageVlmButton).toBeDisabled();
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect.poll(() => retryDatabaseRead(() => retrieveTaskRelations(taskId, getDatabase()).find((relation) => relation.source.taskPageId !== relation.target.taskPageId)?.relationTypeIds)).toEqual([]);

  await page.getByRole("button", { name: "関連を編集" }).click();
  const editDialog = page.getByRole("dialog", { name: "関連を編集" });
  await editDialog.getByRole("radio", { name: "現在 → 対象" }).check();
  await editDialog.getByRole("radio", { name: /box: Left column/ }).check();
  await editDialog.getByRole("checkbox", { name: relationTypesTestData[0].name }).uncheck();
  await editDialog.getByRole("button", { name: "関連を編集" }).click();
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect.poll(() => {
    const relations = retryDatabaseRead(() => retrieveTaskRelations(taskId, getDatabase()));
    if (relations === null) return null;
    const relation = relations.find((candidate) => candidate.source.taskPageId !== candidate.target.taskPageId);
    return relation === undefined ? null : { sourcePageId: relation.source.taskPageId, targetNodeId: relation.target.nodeId, typeIds: relation.relationTypeIds };
  }).toEqual({ sourcePageId: taskPageId, targetNodeId: "box-left", typeIds: [] });

  const sourcePageUrl = page.url();
  await crossPageRelationItem.getByRole("button", { name: /P1 box:Left column/ }).click();
  await expect(page).not.toHaveURL(sourcePageUrl);
  const targetPageIds = await annotationPageIds(page);
  expect(targetPageIds.taskPageId).not.toBe(taskPageId);
  await page.getByRole("button", { name: "グラフ" }).click();
  await expect(stage).toHaveAttribute("data-cross-page-relation-badge-count", "1");

  await page.goto(`${basePath}/annotate/${taskId}/${taskPageId}`);

  await page.getByRole("button", { name: "矩形", exact: true }).click();
  await boxButtonById({ browserPage: page, boxId: "box-small" }).click();
  page.once("dialog", (confirmation) => void confirmation.accept());
  await page.keyboard.press("Delete");
  await page.getByRole("button", { name: "グラフ" }).click();
  await expect(stage).toHaveAttribute("data-cross-page-relation-badge-count", "0");
  await expect(page.getByRole("list", { name: "ページ跨ぎ関連" })).toHaveCount(0);
  await page.getByRole("button", { name: "元に戻す" }).click();
  await expect(stage).toHaveAttribute("data-cross-page-relation-badge-count", "1");
  await expect(page.getByRole("list", { name: "ページ跨ぎ関連" }).getByRole("listitem")).toHaveCount(1);
  await expect.poll(() => retryDatabaseRead(() => retrieveTaskEditorState(taskId, taskPageId, authenticationUserTestData, getDatabase()).page.boxes.some((box) => box.boxId === "box-small"))).toBe(true);
});

test("競合draftを明示破棄した場合だけlatest stateへreloadする", async ({ page }) => {
  const stage = await openAnnotation(page, "002.png");
  const { taskId, taskPageId } = await annotationPageIds(page);
  await createBox(page, stage, { x: 0.52, y: 0.52 });
  const serverState = retrieveTaskEditorState(taskId, taskPageId, authenticationUserTestData, getDatabase());
  const serverBox: AnnotationBox = { boxId: "server-latest", xyxyNormalized: [0.01, 0.01, 0.05, 0.05], categoryIds: [], confidence: 1, text: "latest" };
  saveTaskPageState(taskId, taskPageId, authenticationUserTestData, { contractVersion: 2, baseStateVersion: serverState.stateVersion, baseScopeFingerprint: serverState.scopeFingerprint, boxes: [...serverState.page.boxes, serverBox], groups: serverState.page.groups, relations: serverState.relations }, getDatabase());

  await page.getByRole("button", { name: "保存", exact: true }).click();
  const conflict = page.getByRole("dialog", { name: "保存内容が競合しました" });
  page.once("dialog", (confirmation) => void confirmation.accept());
  await conflict.getByRole("button", { name: "破棄して最新状態を読み込む" }).click();

  await expect(boxButtonById({ browserPage: page, boxId: "server-latest" })).toBeVisible();
  await expect(page.getByRole("button", { name: "元に戻す" })).toBeDisabled();
});

test("別pageだけが更新されたstale saveはscope fingerprintで安全に適用する", async ({ page }) => {
  const stage = await openAnnotation(page, "001.png");
  const { taskId, taskPageId } = await annotationPageIds(page);
  await createBox(page, stage, { x: 0.52, y: 0.52 });
  const pages = listTaskPages(taskId, authenticationUserTestData, getDatabase());
  const otherPage = pages.find((taskPage) => taskPage.fileName === "004.png");
  if (otherPage === undefined) throw new Error("remote task page was not found");
  const otherState = retrieveTaskEditorState(taskId, otherPage.id, authenticationUserTestData, getDatabase());
  saveTaskPageState(taskId, otherPage.id, authenticationUserTestData, { contractVersion: 2, baseStateVersion: otherState.stateVersion, baseScopeFingerprint: otherState.scopeFingerprint, boxes: [], groups: [], relations: [] }, getDatabase());

  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByText("保存しました。")).toBeVisible();
  expect(retrieveTaskEditorState(taskId, taskPageId, authenticationUserTestData, getDatabase()).page.boxes).toHaveLength(annotationBoxesTestData.length + 1);
});

async function openAnnotation(page: import("@playwright/test").Page, fileName: string) {
  await openDocumentTaskPage({ browserPage: page, documentTitle: documentTestData.title });
  return await openDocumentAnnotationPage({ browserPage: page, pageFileName: fileName });
}

async function createBox(page: import("@playwright/test").Page, stage: import("@playwright/test").Locator, point: { x: number; y: number }): Promise<void> {
  const clientPoint = await stageClientPoint({ stage, point });
  await page.mouse.dblclick(clientPoint.x, clientPoint.y);
}

async function withAuthenticatedAdmin(run: () => Promise<void>): Promise<void> {
  const db = getDatabase();
  db.query("UPDATE users SET role = 'admin' WHERE id = ?").run(authenticationUserTestData.id);
  try {
    await run();
  } finally {
    db.query("UPDATE users SET role = 'annotator' WHERE id = ?").run(authenticationUserTestData.id);
  }
}
