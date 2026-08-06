import { expect, test } from "./fixtures/playwright-test";
import {
  annotationBoxesTestData,
  annotationEdgesTestData,
  annotationGroupsTestData,
  savedAnnotationsTestData,
} from "./fixtures/annotations";
import { authenticationUserTestData } from "./fixtures/authentication";
import { categoryAliasTestData } from "./fixtures/category-aliases";
import { documentTestData } from "./fixtures/document";
import {
  groupTypesTestData,
  relationTypesTestData,
} from "./fixtures/graph-types";
import {
  importSnapshotsTestData,
  importSourceTestData,
} from "./fixtures/imports";
import type {
  AnnotationBox,
  AnnotationGraphEdge,
  AnnotationGraphGroup,
  AnnotationGraphNode,
  AnnotationRelation,
  AnnotationSaveRequest,
  VlmGraphTypeCandidateRequest,
  VlmGraphTypeCandidateResponse,
  WorkflowStatus,
} from "../src/lib/types/domain";
import {
  boxButtonById,
  boxButtonByText,
  dragOnStage,
  edgeButtonByEndpoints,
  expectBoxGeometry,
  groupButtonById as groupButtonByIdLocator,
  annotationPageIds,
  openDocumentAnnotationPage,
  openDocumentTaskPage,
  stageClientPoint,
  zoomValueForFitControl,
} from "./utils/annotation-board";
import { getDatabase } from "../src/lib/server/db";
import { projectSamePageRelations } from "../src/lib/annotation/relation-conversion";
import { retrieveDocumentByFolder } from "../src/lib/server/repositories/documents";
import {
  blockTask,
  createAnnotationTask,
  listTaskPages,
  listTasksForUser,
  reviewTask,
  submitTask,
} from "../src/lib/server/repositories/tasks";
import {
  retrieveTaskEditorState,
  retrieveTaskRelations,
} from "../src/lib/server/repositories/task-state";
import { updateUserProfile } from "../src/lib/server/repositories/users";

function graphNodeId(node: AnnotationGraphNode): string {
  return node.nodeType === "box" ? node.boxId : node.groupId;
}

function canonicalBoxes(boxes: AnnotationBox[]): AnnotationBox[] {
  return boxes
    .map((box) => ({
      ...box,
      categoryIds: [...box.categoryIds].sort(),
    }))
    .sort((left, right) => left.boxId.localeCompare(right.boxId));
}

// PNGのIHDR/IDATをデコードし、1×1・8-bit grayscale+alpha・不透明黒と確認した最小fixture。
// prompt previewの画像表示だけを検証し、実際のcrop内容には依存させない。
const promptPreviewImageDataUrl =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

function readTaskPageSaveState(taskId: string): Array<{
  taskPageId: string;
  fileName: string;
  saved: boolean;
}> {
  const db = getDatabase();
  return listTaskPages(taskId, authenticationUserTestData, db).map((page) => ({
    taskPageId: page.id,
    fileName: page.fileName,
    saved: page.lastSavedAt !== null,
  }));
}

function readCurrentPageDocument(
  taskId: string,
  taskPageId: string,
): {
  stateVersion: number;
  boxes: AnnotationBox[];
  groups: AnnotationGraphGroup[];
  edges: AnnotationGraphEdge[];
  relations: AnnotationRelation[];
} {
  const state = retrieveTaskEditorState(
    taskId,
    taskPageId,
    authenticationUserTestData,
    getDatabase(),
  );
  return {
    stateVersion: state.stateVersion,
    boxes: canonicalBoxes(state.page.boxes),
    groups: state.page.groups,
    edges: projectSamePageRelations(taskPageId, state.relations),
    relations: state.relations,
  };
}

test("seedされた画像・矩形・group・edgeを表示できる", async ({
  page: browserPage,
}) => {
  // setup project の保存済み認証状態で、seed済みtaskの進捗を確認する。
  await browserPage.goto("/tasks");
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
      canonicalBoxes([
        JSON.parse(boxState ?? "null") as AnnotationBox,
      ]),
    ).toEqual(canonicalBoxes([box]));
  }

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

test("カテゴリ要約ボタンを再クリックすると矩形フィルターを解除できる", async ({
  page: browserPage,
}) => {
  await openDocumentTaskPage({
    browserPage,
    documentTitle: documentTestData.title,
  });
  await openDocumentAnnotationPage({
    browserPage,
    pageFileName: documentTestData.pageFileNames[0],
  });
  const boxRows = browserPage
    .getByRole("list", { name: "矩形" })
    .getByRole("listitem");
  const categorySelect = browserPage.getByRole("combobox", {
    name: "カテゴリ",
  });
  const titleSummaryButton = browserPage
    .getByRole("region", { name: "カテゴリ要約" })
    .getByRole("button", { name: "title 1", exact: true });

  await expect(titleSummaryButton).toHaveAttribute("aria-pressed", "false");
  await titleSummaryButton.click();
  await expect(titleSummaryButton).toHaveAttribute("aria-pressed", "true");
  await expect(categorySelect).toHaveValue("cat-title");
  await expect(boxRows).toHaveCount(1);

  await titleSummaryButton.click();
  await expect(titleSummaryButton).toHaveAttribute("aria-pressed", "false");
  await expect(categorySelect).toHaveValue("all");
  await expect(boxRows).toHaveCount(annotationBoxesTestData.length);
});

test("空ページに作成した矩形を保存すると再読み込み後も復元され、タスク進捗が更新される", async ({
  page: browserPage,
}) => {
  // test-scoped DB fixture が戻した空ページで矩形を1件作成する。
  await openDocumentTaskPage({
    browserPage,
    documentTitle: documentTestData.title,
  });
  const stage = await openDocumentAnnotationPage({
    browserPage,
    pageFileName: documentTestData.pageFileNames[2],
  });
  const boxList = browserPage.getByRole("list", { name: "矩形" });
  const saveButton = browserPage.getByRole("button", { name: "保存" });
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

  await browserPage.goto("/tasks");
  const taskRow = browserPage
    .getByRole("row")
    .filter({ hasText: documentTestData.title });
  await expect(taskRow).toContainText(
    `${savedAnnotationsTestData.length + 1} / ${documentTestData.pageFileNames.length}`,
  );
});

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
  const saveButton = browserPage.getByRole("button", { name: "保存" });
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
  const saveButton = browserPage.getByRole("button", { name: "保存" });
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
  const saveButton = browserPage.getByRole("button", { name: "保存" });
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
      `${annotationUrl.origin}/api/tasks/${taskId}/pages/${taskPageId}/annotations`,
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
  const saveButton = browserPage.getByRole("button", { name: "保存" });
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
  const saveButton = browserPage.getByRole("button", { name: "保存" });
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
  await saveButton.click();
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
  const saveButton = browserPage.getByRole("button", { name: "保存" });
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
  const saveButton = browserPage.getByRole("button", { name: "保存" });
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
  const saveButton = browserPage.getByRole("button", { name: "保存" });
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
  const saveButton = browserPage.getByRole("button", { name: "保存" });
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
  const saveButton = browserPage.getByRole("button", { name: "保存" });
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
  const saveButton = browserPage.getByRole("button", { name: "保存" });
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
});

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
  await browserPage.getByRole("button", { name: "import を読み込む" }).click();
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

  // snapshotの矩形とgraphは閲覧できる。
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
  await edgeButtonByEndpoints({
    browserPage,
    source: previewSnapshot.edges[0].source,
    target: previewSnapshot.edges[0].target,
  }).click();

  // previewでは保存、カテゴリ適用、graph source指定、即時保存dialogを利用できない。
  await expect(
    browserPage.getByRole("button", { name: "保存" }),
  ).toHaveCount(0);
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
  const previewGroupButton = groupButtonByIdLocator({
    browserPage,
    groupId: previewSnapshot.groups[0].groupId,
  });
  expect(
    JSON.parse(
      (await previewGroupButton.getAttribute("data-group-state")) ?? "null",
    ) as unknown,
  ).toEqual(previewSnapshot.groups[0]);
  await previewGroupButton.click();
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
      name: "import snapshot を保存しますか？",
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
  await browserPage.getByRole("button", { name: "import を読み込む" }).click();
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
      name: "import snapshot を保存しますか？",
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
  await importSaveDialog.getByRole("button", { name: "保存" }).click();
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
    browserPage.getByRole("button", { name: "保存" }),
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
    browserPage.getByRole("button", { name: "保存" }),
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
    browserPage.getByRole("button", { name: "保存" }),
  ).toBeDisabled();

  // graphも保存済みcurrent stateからgroup・edge・type・endpointまで復元される。
  await browserPage
    .getByRole("button", { name: "グラフ", exact: true })
    .click();
  const restoredEdgeRows = browserPage
    .getByRole("list", { name: "関連" })
    .getByRole("listitem");
  await expect(restoredEdgeRows).toHaveCount(previewSnapshot.edges.length);
  const restoredEdgeButton = edgeButtonByEndpoints({
    browserPage,
    source: previewSnapshot.edges[0].source,
    target: previewSnapshot.edges[0].target,
  });
  await expect(restoredEdgeButton).toContainText(relationTypesTestData[0].name);
  await expect(restoredEdgeButton).toContainText(
    `${graphNodeId(previewSnapshot.edges[0].source)} -> ${graphNodeId(previewSnapshot.edges[0].target)}`,
  );
  await browserPage.getByRole("tab", { name: "グループ", exact: true }).click();
  const restoredGroupRows = browserPage
    .getByRole("list", { name: "グループ" })
    .getByRole("listitem");
  await expect(restoredGroupRows).toHaveCount(previewSnapshot.groups.length);
  const restoredGroupButton = groupButtonByIdLocator({
    browserPage,
    groupId: previewSnapshot.groups[0].groupId,
  });
  await expect(restoredGroupButton).toContainText(groupTypesTestData[0].name);
  await expect(restoredGroupButton).toContainText(
    String(previewSnapshot.groups[0].members.length),
  );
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
  await browserPage.getByRole("button", { name: "import を読み込む" }).click();
  await expect(browserPage).toHaveURL((url) =>
    url.searchParams.has("loadImport"),
  );
  await expect(stage).toHaveAttribute("aria-busy", "false");
  const importSaveDialog = browserPage.getByRole("dialog").filter({
    has: browserPage.getByRole("heading", {
      name: "import snapshot を保存しますか？",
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
  const saveButton = browserPage.getByRole("button", { name: "保存" });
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
  const restoredEdgeButton = edgeButtonByEndpoints({
    browserPage,
    source: importSnapshotsTestData[0].edges[0].source,
    target: importSnapshotsTestData[0].edges[0].target,
  });
  await expect(restoredEdgeButton).toContainText(relationTypesTestData[0].name);
  await expect(restoredEdgeButton).toContainText(
    `${graphNodeId(importSnapshotsTestData[0].edges[0].source)} -> ${graphNodeId(importSnapshotsTestData[0].edges[0].target)}`,
  );
  await browserPage.getByRole("tab", { name: "グループ", exact: true }).click();
  const restoredGroupRows = browserPage
    .getByRole("list", { name: "グループ" })
    .getByRole("listitem");
  await expect(restoredGroupRows).toHaveCount(
    importSnapshotsTestData[0].groups.length,
  );
  const restoredGroupButton = groupButtonByIdLocator({
    browserPage,
    groupId: importSnapshotsTestData[0].groups[0].groupId,
  });
  await expect(restoredGroupButton).toContainText(groupTypesTestData[0].name);
  await expect(restoredGroupButton).toContainText(
    String(importSnapshotsTestData[0].groups[0].members.length),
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

  // snapshotを持たないsourceを保存済みページへ明示読込する。
  await browserPage.getByRole("checkbox", { name: "プレビュー" }).uncheck();
  await browserPage
    .getByRole("combobox", { name: "ロード元" })
    .selectOption(importSourceTestData.id);
  await browserPage.getByRole("button", { name: "import を読み込む" }).click();
  await expect(browserPage).toHaveURL((url) =>
    url.searchParams.has("loadImport"),
  );
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await expect(
    browserPage.getByText(
      "選択したロード元にはこのページの snapshot がありません。",
      { exact: true },
    ),
  ).toBeVisible();

  // 不足時はimport編集を開始せず、既存current stateの全矩形をcleanなまま維持する。
  const importSaveDialog = browserPage.getByRole("dialog").filter({
    has: browserPage.getByRole("heading", {
      name: "import snapshot を保存しますか？",
    }),
  });
  await expect(importSaveDialog).not.toBeVisible();
  await expect(
    browserPage.getByRole("button", { name: "保存" }),
  ).toBeDisabled();
  await expectExistingRevision();
  expect(annotationPostCount).toBe(0);
  expectStoredState();

  // reloadしても不足メッセージと保存済みcurrent stateが変わらない。
  await browserPage.reload();
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await expect(
    browserPage.getByText(
      "選択したロード元にはこのページの snapshot がありません。",
      { exact: true },
    ),
  ).toBeVisible();
  await expectExistingRevision();
  await expect(importSaveDialog).not.toBeVisible();
  await expect(
    browserPage.getByRole("button", { name: "保存" }),
  ).toBeDisabled();
  expect(annotationPostCount).toBe(0);
  expectStoredState();
});

test("同じimport sourceは未保存ページだけ自動適用し保存済みページを上書きしない", async ({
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
      name: "import snapshot を保存しますか？",
    }),
  });
  const { taskId } = await annotationPageIds(browserPage);
  // 同じsource queryでページ間を移動する間、全ページの保存baselineが不変かrepositoryから読む。
  const expectPageState = (): void => {
    const pageState = readTaskPageSaveState(taskId);
    expect(
      pageState.map(({ fileName, saved }) => ({
        fileName,
        saved,
      })),
    ).toEqual(
      documentTestData.pageFileNames.map((fileName, index) => ({
        fileName,
        saved: index < savedAnnotationsTestData.length,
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
      browserPage.getByRole("button", { name: "保存" }),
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

  await test.step("未保存ページだけsnapshotをeditableに自動適用する", async () => {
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
    await expect(importSaveDialog).toBeVisible();
    await importSaveDialog
      .getByRole("button", { name: "編集を続ける" })
      .click();
    await expect(importSaveDialog).not.toBeVisible();
    await expect(
      browserPage.getByRole("button", { name: "保存" }),
    ).toBeEnabled();
    expect(annotationPostCount).toBe(0);
    expectPageState();
  });
});

const lockedWorkflowStatuses = [
  "submitted",
  "reviewed",
  "blocked",
] as const satisfies readonly WorkflowStatus[];

for (const workflowStatus of lockedWorkflowStatuses) {
  test(`${workflowStatus}では矩形・カテゴリ・graph・保存を編集できない`, async ({
    page: browserPage,
  }) => {
    // 各readonly workflowをrepository経由で作り、UIとserver保存境界を同じ状態から検証する。
    const db = getDatabase();
    const task = listTasksForUser(authenticationUserTestData, db).find(
      (candidate) => candidate.documentTitle === documentTestData.title,
    );
    if (task === undefined)
      throw new Error("Playwright annotation task was not found.");
    const adminUser = {
      ...authenticationUserTestData,
      role: "admin" as const,
    };
    if (workflowStatus === "submitted") {
      submitTask(task.id, authenticationUserTestData, db);
    } else if (workflowStatus === "reviewed") {
      submitTask(task.id, authenticationUserTestData, db);
      reviewTask(task.id, adminUser, db);
    } else {
      blockTask({ taskId: task.id, body: "E2E blocked state" }, adminUser, db);
    }
    const lockedTask = listTasksForUser(adminUser, db).find(
      (candidate) => candidate.id === task.id,
    );
    expect(lockedTask).toMatchObject({
      workflowStatus,
      blockedFromStatus: workflowStatus === "blocked" ? "in_progress" : null,
    });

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
    const { stage, boxList, taskPageId } =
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
        const { taskPageId } = await annotationPageIds(browserPage);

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

        return { stage, boxList, taskPageId };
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
        browserPage.getByRole("button", { name: "保存" }),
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
          name: "import snapshot を保存しますか？",
        }),
      ).toHaveCount(0);
      await expect(
        browserPage.getByRole("button", { name: "保存" }),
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

    await test.step("直接の保存APIも拒否する", async () => {
      // UIを迂回した保存requestもserver側のworkflow認可で拒否する。
      const annotationUrl = new URL(browserPage.url());
      const forbiddenSaveBoxes: AnnotationBox[] = annotationBoxesTestData.map(
        (box) =>
          box.boxId === annotationBoxesTestData[0].boxId
            ? { ...box, xyxyNormalized: [0.108, 0.075, 0.908, 0.175] }
            : box,
      );
      const lockedState = retrieveTaskEditorState(
        task.id,
        taskPageId,
        authenticationUserTestData,
        db,
      );
      const forbiddenSavePayload = {
        contractVersion: 2,
        baseStateVersion: lockedState.stateVersion,
        baseScopeFingerprint: lockedState.scopeFingerprint,
        boxes: forbiddenSaveBoxes,
        groups: annotationGroupsTestData,
        relations: lockedState.relations,
      } satisfies AnnotationSaveRequest;
      const forbiddenSaveResponse = await browserPage
        .context()
        .request.post(
          `${annotationUrl.origin}/api/tasks/${task.id}/pages/${taskPageId}/annotations`,
          {
            headers: { origin: annotationUrl.origin },
            data: forbiddenSavePayload,
          },
        );
      expect(forbiddenSaveResponse.status()).toBe(403);
      await expect(forbiddenSaveResponse.json()).resolves.toMatchObject({
        error: { code: "forbidden", reason: expect.any(String) },
      });
      expect(readCurrentPageDocument(task.id, taskPageId)).toMatchObject({
        stateVersion: lockedState.stateVersion,
        boxes: canonicalBoxes(annotationBoxesTestData),
        groups: annotationGroupsTestData,
        edges: annotationEdgesTestData,
      });
    });
  });
}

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
  await browserPage.goto("/tasks");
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
  const saveButton = browserPage.getByRole("button", { name: "保存" });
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
  await browserPage.goto("/tasks");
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
  const saveButton = browserPage.getByRole("button", { name: "保存" });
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
  const saveButton = browserPage.getByRole("button", { name: "保存" });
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
  const saveButton = browserPage.getByRole("button", { name: "保存" });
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

test("graph参照中の矩形削除を確認しキャンセル後に整合して削除できる", async ({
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
  const leftBox = boxButtonById({
    browserPage,
    boxId: "box-left",
  });
  const rightBox = boxButtonById({
    browserPage,
    boxId: "box-right",
  });
  const saveButton = browserPage.getByRole("button", { name: "保存" });
  const { taskId, taskPageId } = await annotationPageIds(browserPage);
  const deleteConfirmationMessage =
    "矩形 2 件、空になるグループ 1 件、関連 1 件を削除します（ページ跨ぎ 0 件、相手ページ: -）。まとめて削除しますか？";
  const deletedBoxIds = new Set(["box-left", "box-right"]);
  const expectedBoxes = annotationBoxesTestData.filter(
    (box) => !deletedBoxIds.has(box.boxId),
  );
  const expectedGroups = [
    {
      ...annotationGroupsTestData[1],
      members: [annotationGroupsTestData[1].members[0]],
    },
  ];
  const handleNextDeleteDialog = (
    action: "accept" | "dismiss",
  ): Promise<{ type: string; message: string }> =>
    new Promise((resolve, reject) => {
      browserPage.once("dialog", async (dialog) => {
        try {
          const result = { type: dialog.type(), message: dialog.message() };
          if (action === "accept") await dialog.accept();
          else await dialog.dismiss();
          resolve(result);
        } catch (caught) {
          reject(caught);
        }
      });
    });

  // 子groupを空にする2矩形の削除を最初はキャンセルし、client state全体とdirtyを維持する。
  await leftBox.click();
  await rightBox.click({ modifiers: ["Shift"] });
  const cancelledDialogPromise = handleNextDeleteDialog("dismiss");
  await browserPage.keyboard.press("Delete");
  await expect(cancelledDialogPromise).resolves.toEqual({
    type: "confirm",
    message: deleteConfirmationMessage,
  });
  await expect(boxList.getByRole("button")).toHaveCount(
    annotationBoxesTestData.length,
  );
  for (const box of annotationBoxesTestData) {
    const boxState = await boxButtonById({
      browserPage,
      boxId: box.boxId,
    }).getAttribute("data-box-state");
    expect(boxState).not.toBeNull();
    expect(
      canonicalBoxes([
        JSON.parse(boxState ?? "null") as AnnotationBox,
      ]),
    ).toEqual(canonicalBoxes([box]));
  }
  await expect(saveButton).toBeDisabled();
  await browserPage
    .getByRole("button", { name: "グラフ", exact: true })
    .click();
  const edgeRows = browserPage
    .getByRole("list", { name: "関連" })
    .getByRole("listitem");
  const graphTabs = browserPage.getByRole("tablist", { name: "グラフ" });
  const relationsTab = graphTabs.getByRole("tab", {
    name: "関連",
    exact: true,
  });
  const groupsTab = graphTabs.getByRole("tab", {
    name: "グループ",
    exact: true,
  });
  const relationsPanel = browserPage.locator("#graph-panel-relations");
  const groupsPanel = browserPage.locator("#graph-panel-groups");
  const groupRows = browserPage
    .getByRole("list", { name: "グループ" })
    .getByRole("listitem");
  await expect(relationsTab).toHaveAttribute("aria-selected", "true");
  await expect(groupsTab).toHaveAttribute("aria-selected", "false");
  await expect(relationsPanel).toBeVisible();
  await expect(groupsPanel).toBeHidden();
  await expect(edgeRows).toHaveCount(annotationEdgesTestData.length);
  const edgeState = await edgeRows
    .getByRole("button")
    .getAttribute("data-edge-state");
  expect(edgeState).not.toBeNull();
  expect(JSON.parse(edgeState ?? "null") as unknown).toEqual(
    annotationEdgesTestData[0],
  );
  await relationsTab.focus();
  await browserPage.keyboard.press("ArrowRight");
  await expect(groupsTab).toBeFocused();
  await expect(groupsTab).toHaveAttribute("aria-selected", "true");
  await expect(relationsTab).toHaveAttribute("aria-selected", "false");
  await expect(relationsPanel).toBeHidden();
  await expect(groupsPanel).toBeVisible();
  await expect(groupRows).toHaveCount(annotationGroupsTestData.length);
  for (const group of annotationGroupsTestData) {
    const groupState = await groupButtonByIdLocator({
      browserPage,
      groupId: group.groupId,
    }).getAttribute("data-group-state");
    expect(groupState).not.toBeNull();
    expect(JSON.parse(groupState ?? "null") as unknown).toEqual(group);
  }
  await groupButtonByIdLocator({
    browserPage,
    groupId: annotationGroupsTestData[1].groupId,
  }).click();
  const groupMemberRows = browserPage
    .getByRole("region", { name: "group member" })
    .getByRole("listitem");
  await expect(groupMemberRows).toHaveCount(2);
  await expect(groupMemberRows.filter({ hasText: "box-title" })).toHaveCount(1);

  // 同じ2矩形の削除を承認し、空の子groupと親member、参照edgeまで再帰的に整理する。
  await browserPage.getByRole("button", { name: "矩形", exact: true }).click();
  await leftBox.click();
  await rightBox.click({ modifiers: ["Shift"] });
  const acceptedDialogPromise = handleNextDeleteDialog("accept");
  await browserPage.keyboard.press("Delete");
  await expect(acceptedDialogPromise).resolves.toEqual({
    type: "confirm",
    message: deleteConfirmationMessage,
  });
  await expect(leftBox).toHaveCount(0);
  await expect(rightBox).toHaveCount(0);
  await expect(boxList.getByRole("button")).toHaveCount(expectedBoxes.length);
  await expect(saveButton).toBeEnabled();
  await browserPage
    .getByRole("button", { name: "グラフ", exact: true })
    .click();
  await relationsTab.click();
  await expect(edgeRows).toHaveCount(0);
  await groupsTab.click();
  await expect(groupRows).toHaveCount(expectedGroups.length);
  const remainingGroupState = await groupRows
    .getByRole("button")
    .getAttribute("data-group-state");
  expect(remainingGroupState).not.toBeNull();
  expect(JSON.parse(remainingGroupState ?? "null") as unknown).toEqual(
    expectedGroups[0],
  );
  await groupRows.getByRole("button").click();
  await expect(groupMemberRows).toHaveCount(1);
  await expect(groupMemberRows.filter({ hasText: "box-title" })).toHaveCount(1);

  // 整理済みgraphをcurrent stateへ保存する。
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

  // reload後とDB current stateでも矩形・Relation・nested group memberの整合を維持する。
  await browserPage.reload();
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await expect(leftBox).toHaveCount(0);
  await expect(rightBox).toHaveCount(0);
  await browserPage
    .getByRole("button", { name: "グラフ", exact: true })
    .click();
  await expect(edgeRows).toHaveCount(0);
  await groupsTab.click();
  await expect(groupRows).toHaveCount(expectedGroups.length);
  await groupRows.getByRole("button").click();
  await expect(groupMemberRows).toHaveCount(1);
  await expect(groupMemberRows.filter({ hasText: "box-title" })).toHaveCount(1);

  const currentState = readCurrentPageDocument(taskId, taskPageId);
  const actualBoxes = currentState.boxes
    .map((box) => ({ ...box, categoryIds: [...box.categoryIds].sort() }))
    .sort((left, right) => left.boxId.localeCompare(right.boxId));
  const normalizedExpectedBoxes = expectedBoxes
    .map((box) => ({ ...box, categoryIds: [...box.categoryIds].sort() }))
    .sort((left, right) => left.boxId.localeCompare(right.boxId));
  expect(actualBoxes).toEqual(normalizedExpectedBoxes);
  expect(currentState.edges).toEqual([]);
  expect(currentState.groups).toEqual(expectedGroups);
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
  const saveButton = browserPage.getByRole("button", { name: "保存" });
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
  const importSourceSelect = browserPage.getByRole("combobox", {
    name: "ロード元",
  });
  const zoomValue = zoomValueForFitControl(browserPage);
  const saveButton = browserPage.getByRole("button", { name: "保存" });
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

  // 矩形を選択したままimport selectへfocusを移し、Deleteが矩形削除へ伝播しないことを確認する。
  await leftColumnBox.click();
  await expect(leftColumnBox).toHaveAttribute("aria-pressed", "true");
  const originalBoxState = await leftColumnBox.getAttribute("data-box-state");
  await importSourceSelect.focus();
  await expect(importSourceSelect).toBeFocused();
  await browserPage.keyboard.press("Delete");
  await expect(importSourceSelect).toBeFocused();
  await expect(leftColumnBox).toHaveCount(1);
  await expect(leftColumnBox).toHaveAttribute("aria-pressed", "true");
  await expect(leftColumnBox).toHaveAttribute(
    "data-box-state",
    originalBoxState ?? "",
  );
  await expect(saveButton).toBeDisabled();

  // select自身のArrowDownはoptionだけを変更し、選択矩形を移動しない。
  await browserPage.keyboard.press("ArrowDown");
  await expect(importSourceSelect).toBeFocused();
  await expect(importSourceSelect).toHaveValue(importSourceTestData.id);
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
  await expect(importSourceSelect).toBeFocused();
  await expect(zoomValue).toHaveText(originalZoomValue);
  await browserPage.keyboard.press("-");
  await expect(importSourceSelect).toBeFocused();
  await expect(zoomValue).toHaveText(originalZoomValue);
  const requestCountBeforeNext = annotationDataRequestCount;
  await browserPage.keyboard.press("Control+ArrowRight");
  await passNavigationSchedulingPoint();
  await expect(importSourceSelect).toBeFocused();
  expect(annotationDataRequestCount).toBe(requestCountBeforeNext);
  await expect(browserPage).toHaveURL(originalUrl);
  const requestCountBeforePrevious = annotationDataRequestCount;
  await browserPage.keyboard.press("Control+ArrowLeft");
  await passNavigationSchedulingPoint();
  await expect(importSourceSelect).toBeFocused();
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
      `/admin/preview/${encodeURIComponent(documentTestData.folderName)}/${encodeURIComponent(documentTestData.pageFileNames[1])}`,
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

test("edgeを作成・type変更・retarget・削除して各段階を保存できる", async ({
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
  const graphModeButton = browserPage.getByRole("button", {
    name: "グラフ",
    exact: true,
  });
  const saveButton = browserPage.getByRole("button", { name: "保存" });
  const relationsPanel = browserPage.locator("#graph-panel-relations");
  const edgeRows = browserPage
    .getByRole("list", { name: "関連" })
    .getByRole("listitem");
  const leftBox = boxButtonById({ browserPage, boxId: "box-left" });
  const rightBox = boxButtonById({ browserPage, boxId: "box-right" });
  const titleBox = boxButtonById({ browserPage, boxId: "box-title" });
  const { taskId, taskPageId } = await annotationPageIds(browserPage);
  const expectedSavedBoxes = annotationBoxesTestData
    .map((box) => ({ ...box, categoryIds: [...box.categoryIds].sort() }))
    .sort((left, right) => left.boxId.localeCompare(right.boxId));
  // endpointの意味で各Relationを追跡し、保存・再読込・DB current stateを同じ手順で検証する。
  const edgeButtonForEndpoints = (
    source: AnnotationGraphNode,
    target: AnnotationGraphNode,
  ) => edgeButtonByEndpoints({ browserPage, source, target });

  const saveAndReload = async (input: {
    edges: typeof annotationEdgesTestData;
  }): Promise<void> => {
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
    const payload = JSON.parse(
      saveResponse.request().postData() ?? "null",
    ) as AnnotationSaveRequest;
    expect(payload.contractVersion).toBe(2);
    expect(payload.baseStateVersion).toEqual(expect.any(Number));
    expect(payload.baseScopeFingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect({
      boxes: payload.boxes
        .map((box) => ({
          ...box,
          categoryIds: [...box.categoryIds].sort(),
        }))
        .sort((left, right) => left.boxId.localeCompare(right.boxId)),
      groups: payload.groups,
      edges: projectSamePageRelations(taskPageId, payload.relations),
    }).toEqual({
      boxes: expectedSavedBoxes,
      groups: [],
      edges: input.edges,
    });
    await expect(saveButton).toBeDisabled();

    await browserPage.reload();
    await expect(stage).toHaveAttribute("aria-busy", "false");
    await graphModeButton.click();
    await expect(edgeRows).toHaveCount(input.edges.length);
    for (const edge of input.edges) {
      const edgeButton = edgeButtonForEndpoints(edge.source, edge.target);
      await expect(edgeButton).toHaveCount(1);
      const edgeState = await edgeButton.getAttribute("data-edge-state");
      expect(edgeState).not.toBeNull();
      expect(JSON.parse(edgeState ?? "null") as unknown).toEqual(edge);
    }
    const currentState = readCurrentPageDocument(taskId, taskPageId);
    expect(currentState.boxes).toEqual(expectedSavedBoxes);
    expect(currentState.groups).toEqual([]);
    expect(currentState.edges).toEqual(input.edges);
  };

  // 左矩形をsourceとして確定し、右矩形をtargetに選んでuntyped edgeを作成する。
  await graphModeButton.click();
  await expect(edgeRows).toHaveCount(0);
  await leftBox.click();
  await relationsPanel
    .getByRole("button", { name: "source として選択" })
    .click();
  await expect(relationsPanel.getByRole("status")).toContainText("box-left");
  await expect(relationsPanel.getByText("target を選択")).toBeVisible();
  await rightBox.click();
  await expect(edgeRows).toHaveCount(1);
  const createdEdgeButton = edgeButtonForEndpoints(
    { nodeType: "box", boxId: "box-left" },
    { nodeType: "box", boxId: "box-right" },
  );
  await expect(createdEdgeButton).toHaveCount(1);
  const createdEdgeState =
    await createdEdgeButton.getAttribute("data-edge-state");
  if (createdEdgeState === null)
    throw new Error("Created edge state was not exposed.");
  const createdEdge = JSON.parse(createdEdgeState) as AnnotationGraphEdge;
  expect(createdEdge).toEqual({
    edgeId: expect.any(String),
    relationTypeIds: [],
    source: { nodeType: "box", boxId: "box-left" },
    target: { nodeType: "box", boxId: "box-right" },
  });
  await saveAndReload({
    edges: [createdEdge],
  });

  // reload後のRelationを選び、relation typeを付与して保存する。
  await createdEdgeButton.click();
  const relationTypeCheckbox = relationsPanel.getByRole("checkbox", {
    name: relationTypesTestData[0].name,
  });
  await relationTypeCheckbox.check();
  await expect(relationTypeCheckbox).toBeChecked();
  const typedEdge = {
    ...createdEdge,
    relationTypeIds: [relationTypesTestData[0].id],
  };
  await expect
    .poll(async () => {
      const state = await createdEdgeButton.getAttribute("data-edge-state");
      return JSON.parse(state ?? "null") as unknown;
    })
    .toEqual(typedEdge);
  await saveAndReload({
    edges: [typedEdge],
  });

  // target付け替えmodeでtitle矩形を選び、同じedge IDのendpointだけを更新する。
  await createdEdgeButton.click();
  await relationsPanel
    .getByRole("button", { name: "target を付け替え" })
    .click();
  await titleBox.click();
  const retargetedEdge = {
    ...typedEdge,
    target: { nodeType: "box" as const, boxId: "box-title" },
  };
  const retargetedEdgeButton = edgeButtonForEndpoints(
    retargetedEdge.source,
    retargetedEdge.target,
  );
  await expect(createdEdgeButton).toHaveCount(0);
  await expect(retargetedEdgeButton).toHaveCount(1);
  await expect(retargetedEdgeButton).toHaveAttribute("data-edge-state", /.+/);
  const retargetedEdgeState =
    await retargetedEdgeButton.getAttribute("data-edge-state");
  expect(JSON.parse(retargetedEdgeState ?? "null") as unknown).toEqual(
    retargetedEdge,
  );
  await saveAndReload({
    edges: [retargetedEdge],
  });

  // retarget済みRelationを削除し、空graphを保存する。
  await retargetedEdgeButton.click();
  await relationsPanel
    .getByRole("button", { name: "削除", exact: true })
    .click();
  await expect(edgeRows).toHaveCount(0);
  await saveAndReload({
    edges: [],
  });
});

test("groupを作成してtype・member追加・並べ替え・削除を保存できる", async ({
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
  const leftBox = boxButtonById({ browserPage, boxId: "box-left" });
  const rightBox = boxButtonById({ browserPage, boxId: "box-right" });
  const titleBox = boxButtonById({ browserPage, boxId: "box-title" });
  const saveButton = browserPage.getByRole("button", { name: "保存" });
  const groupRows = browserPage
    .getByRole("list", { name: "グループ" })
    .getByRole("listitem");
  const groupsPanel = browserPage.locator("#graph-panel-groups");
  const memberRows = browserPage
    .getByRole("region", { name: "group member" })
    .getByRole("listitem");
  const { taskId, taskPageId } = await annotationPageIds(browserPage);

  // DOMに公開されたgroup stateを操作ごとに読み、動的IDとmember順をpayloadまで引き継ぐ。
  const readOnlyGroupState = async (): Promise<AnnotationGraphGroup> => {
    await expect(groupRows).toHaveCount(1);
    const state = await groupRows
      .getByRole("button")
      .getAttribute("data-group-state");
    if (state === null) throw new Error("Group state was not exposed.");
    return JSON.parse(state) as AnnotationGraphGroup;
  };
  const expectOnlyGroupState = async (
    expected: AnnotationGraphGroup,
  ): Promise<void> => {
    await expect.poll(async () => await readOnlyGroupState()).toEqual(expected);
  };

  // 2矩形を追加選択してgroups tabへ移り、選択順をmember順にしたuntyped groupを作成する。
  await leftBox.click();
  await rightBox.click({ modifiers: ["Shift"] });
  await browserPage
    .getByRole("button", { name: "グラフ", exact: true })
    .click();
  await browserPage.getByRole("tab", { name: "グループ", exact: true }).click();
  await expect(groupRows).toHaveCount(0);
  await groupsPanel.getByRole("button", { name: "グループ作成" }).click();
  const createdGroup = await readOnlyGroupState();
  expect(createdGroup).toEqual({
    groupId: expect.any(String),
    groupTypeIds: [],
    members: [
      {
        memberId: expect.any(String),
        memberType: "box",
        memberBoxId: "box-left",
        memberOrder: 0,
      },
      {
        memberId: expect.any(String),
        memberType: "box",
        memberBoxId: "box-right",
        memberOrder: 1,
      },
    ],
  });
  await expect(memberRows).toHaveCount(2);
  await expect(memberRows).toContainText(["box-left", "box-right"]);

  // group typeを付け、title矩形を末尾memberとして追加する。
  const groupTypeCheckbox = groupsPanel.getByRole("checkbox", {
    name: groupTypesTestData[0].name,
  });
  await groupTypeCheckbox.check();
  await expect(groupTypeCheckbox).toBeChecked();
  const typedGroup: AnnotationGraphGroup = {
    ...createdGroup,
    groupTypeIds: [groupTypesTestData[0].id],
  };
  await expectOnlyGroupState(typedGroup);
  await titleBox.click();
  await groupsPanel.getByRole("button", { name: "member を追加" }).click();
  await expect
    .poll(async () => (await readOnlyGroupState()).members.length)
    .toBe(3);
  const addedGroup = await readOnlyGroupState();
  expect(addedGroup.groupId).toBe(typedGroup.groupId);
  expect(addedGroup.groupTypeIds).toEqual(typedGroup.groupTypeIds);
  expect(addedGroup.members).toHaveLength(3);
  expect(addedGroup.members.slice(0, 2)).toEqual(typedGroup.members);
  expect(addedGroup.members[2]).toEqual({
    memberId: expect.any(String),
    memberType: "box",
    memberBoxId: "box-title",
    memberOrder: 2,
  });
  const titleMember = addedGroup.members[2];
  if (titleMember === undefined)
    throw new Error("Added title member was not found.");

  // titleを上へ、leftを下へ動かしてtitle/left/right順にし、leftを削除してtitle/right順へ詰める。
  await memberRows
    .filter({ hasText: "box-title" })
    .getByRole("button", { name: "上へ移動" })
    .click();
  const movedUpMembers = [
    { ...createdGroup.members[0], memberOrder: 0 },
    { ...titleMember, memberOrder: 1 },
    { ...createdGroup.members[1], memberOrder: 2 },
  ];
  const movedUpGroup = { ...typedGroup, members: movedUpMembers };
  await expectOnlyGroupState(movedUpGroup);
  await memberRows
    .filter({ hasText: "box-left" })
    .getByRole("button", { name: "下へ移動" })
    .click();
  const movedDownMembers = [
    { ...titleMember, memberOrder: 0 },
    { ...createdGroup.members[0], memberOrder: 1 },
    { ...createdGroup.members[1], memberOrder: 2 },
  ];
  const movedDownGroup = { ...typedGroup, members: movedDownMembers };
  await expectOnlyGroupState(movedDownGroup);
  await memberRows
    .filter({ hasText: "box-left" })
    .getByRole("button", { name: "削除", exact: true })
    .click();
  const finalMembers = [
    { ...titleMember, memberOrder: 0 },
    { ...createdGroup.members[1], memberOrder: 1 },
  ];
  const finalGroup = { ...typedGroup, members: finalMembers };
  await expectOnlyGroupState(finalGroup);
  await expect(memberRows).toHaveCount(2);
  await expect(memberRows).toContainText(["box-title", "box-right"]);

  // 最終member順をcurrent stateへ保存する。
  const saveResponsePromise = browserPage.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname.endsWith("/annotations"),
  );
  await expect(saveButton).toBeEnabled();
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
  expect(savePayload.contractVersion).toBe(2);
  expect(savePayload.baseStateVersion).toEqual(expect.any(Number));
  expect(savePayload.baseScopeFingerprint).toMatch(/^[0-9a-f]{64}$/);
  expect(savePayload.groups).toEqual([finalGroup]);
  expect(savePayload.relations).toEqual([]);
  const expectedSavedBoxes = annotationBoxesTestData
    .map((box) => ({ ...box, categoryIds: [...box.categoryIds].sort() }))
    .sort((left, right) => left.boxId.localeCompare(right.boxId));
  expect(
    savePayload.boxes
      .map((box) => ({ ...box, categoryIds: [...box.categoryIds].sort() }))
      .sort((left, right) => left.boxId.localeCompare(right.boxId)),
  ).toEqual(expectedSavedBoxes);
  await expect(saveButton).toBeDisabled();

  // reload後もtypeとmember ID/orderを含むgroup全体を復元し、DB current stateも一致する。
  await browserPage.reload();
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await browserPage
    .getByRole("button", { name: "グラフ", exact: true })
    .click();
  await browserPage.getByRole("tab", { name: "グループ", exact: true }).click();
  await expectOnlyGroupState(finalGroup);
  await groupRows.getByRole("button").click();
  await expect(groupTypeCheckbox).toBeChecked();
  await expect(memberRows).toHaveCount(2);
  await expect(memberRows).toContainText(["box-title", "box-right"]);
  const currentState = readCurrentPageDocument(taskId, taskPageId);
  expect(currentState.boxes).toEqual(expectedSavedBoxes);
  expect(currentState.groups).toEqual([finalGroup]);
  expect(currentState.edges).toEqual([]);
});

test("nested groupの循環候補と深さ5になる候補を無効化してgraphを維持する", async ({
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
  const groupsPanel = browserPage.locator("#graph-panel-groups");
  const groupRows = browserPage
    .getByRole("list", { name: "グループ" })
    .getByRole("listitem");
  const groupButtons = groupRows.getByRole("button");
  const saveButton = browserPage.getByRole("button", { name: "保存" });
  const { taskId, taskPageId } = await annotationPageIds(browserPage);

  // 動的に生成されるgroup IDは公開stateで追跡し、並び順には依存しない。
  const groupButtonById = (groupId: string) =>
    groupButtonByIdLocator({ browserPage, groupId });
  const readGroupStates = async (
    expectedCount: number,
  ): Promise<AnnotationGraphGroup[]> => {
    await expect(groupRows).toHaveCount(expectedCount);
    const buttons = await groupButtons.all();
    return await Promise.all(
      buttons.map(async (button) => {
        const state = await button.getAttribute("data-group-state");
        if (state === null) throw new Error("Group state was not exposed.");
        return JSON.parse(state) as AnnotationGraphGroup;
      }),
    );
  };
  const expectGroupState = async (
    expected: AnnotationGraphGroup,
  ): Promise<void> => {
    const button = groupButtonById(expected.groupId);
    await expect(button).toHaveCount(1);
    await expect
      .poll(async () => {
        const state = await button.getAttribute("data-group-state");
        return JSON.parse(state ?? "null") as unknown;
      })
      .toEqual(expected);
  };

  await browserPage
    .getByRole("button", { name: "グラフ", exact: true })
    .click();
  await browserPage.getByRole("tab", { name: "グループ", exact: true }).click();
  await expect(groupRows).toHaveCount(0);

  // 4階層chain用のg1..g4と、深さ超過候補g5をそれぞれ1矩形からUIで作る。
  const createdGroups: AnnotationGraphGroup[] = [];
  const createGroupFromBox = async (boxId: string): Promise<void> => {
    await boxButtonById({ browserPage, boxId }).click();
    await groupsPanel.getByRole("button", { name: "グループ作成" }).click();
    const states = await readGroupStates(createdGroups.length + 1);
    const created = states.find(
      (group) =>
        !createdGroups.some((known) => known.groupId === group.groupId),
    );
    if (created === undefined) throw new Error("New group was not found.");
    expect(created).toEqual({
      groupId: expect.any(String),
      groupTypeIds: [],
      members: [
        {
          memberId: expect.any(String),
          memberType: "box",
          memberBoxId: boxId,
          memberOrder: 0,
        },
      ],
    });
    createdGroups.push(created);
  };
  await createGroupFromBox("box-title");
  await createGroupFromBox("box-left");
  await createGroupFromBox("box-right");
  await createGroupFromBox("box-small");
  await createGroupFromBox("box-title");
  const [g1, g2, g3, g4, g5] = createdGroups;
  if (
    g1 === undefined ||
    g2 === undefined ||
    g3 === undefined ||
    g4 === undefined ||
    g5 === undefined
  )
    throw new Error("Five groups were not created.");

  // g3→g4、g2→g3、g1→g2の順にmember追加し、最大許容の4階層chainを作る。
  const addNestedGroup = async (
    target: AnnotationGraphGroup,
    member: AnnotationGraphGroup,
  ): Promise<AnnotationGraphGroup> => {
    // groups tabでは選択中group以外のclickはmember候補になるため、target切替前に選択を明示解除する。
    await browserPage.keyboard.press("Escape");
    await groupButtonById(target.groupId).click();
    const memberButton = groupButtonById(member.groupId);
    await expect(memberButton).toBeEnabled();
    await memberButton.click();
    const addMembersButton = groupsPanel.getByRole("button", {
      name: "member を追加",
    });
    await expect(addMembersButton).toBeEnabled();
    await addMembersButton.click();
    await expect
      .poll(async () => {
        const states = await readGroupStates(5);
        return states.find((group) => group.groupId === target.groupId)?.members
          .length;
      })
      .toBe(target.members.length + 1);
    const updated = (await readGroupStates(5)).find(
      (group) => group.groupId === target.groupId,
    );
    if (updated === undefined)
      throw new Error("Nested target group was not found.");
    expect(updated.members).toHaveLength(target.members.length + 1);
    expect(updated.members.slice(0, target.members.length)).toEqual(
      target.members,
    );
    expect(
      updated.members.find(
        (candidate) =>
          candidate.memberType === "group" &&
          candidate.memberGroupId === member.groupId,
      ),
    ).toEqual({
      memberId: expect.any(String),
      memberType: "group",
      memberGroupId: member.groupId,
      memberOrder: target.members.length,
    });
    return updated;
  };
  const nestedG3 = await addNestedGroup(g3, g4);
  const nestedG2 = await addNestedGroup(g2, nestedG3);
  const nestedG1 = await addNestedGroup(g1, nestedG2);
  const expectedGroups = [nestedG1, nestedG2, nestedG3, g4, g5];
  for (const group of expectedGroups) await expectGroupState(group);

  // 5 group作成と3回の合法な入れ子追加だけを保存し、invalid操作前のclean baselineにする。
  const saveResponsePromise = browserPage.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname.endsWith("/annotations"),
  );
  await expect(saveButton).toBeEnabled();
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
  expect(savePayload.contractVersion).toBe(2);
  expect(savePayload.baseStateVersion).toEqual(expect.any(Number));
  expect(savePayload.baseScopeFingerprint).toMatch(/^[0-9a-f]{64}$/);
  expect(savePayload.groups).toEqual(expectedGroups);
  expect(savePayload.relations).toEqual([]);
  const expectedSavedBoxes = annotationBoxesTestData
    .map((box) => ({ ...box, categoryIds: [...box.categoryIds].sort() }))
    .sort((left, right) => left.boxId.localeCompare(right.boxId));
  expect(
    savePayload.boxes
      .map((box) => ({ ...box, categoryIds: [...box.categoryIds].sort() }))
      .sort((left, right) => left.boxId.localeCompare(right.boxId)),
  ).toEqual(expectedSavedBoxes);
  await expect(saveButton).toBeDisabled();

  // reload後、cycle候補だけがdisabledで独立leafはenabledになる対照を確認する。
  await browserPage.reload();
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await browserPage
    .getByRole("button", { name: "グラフ", exact: true })
    .click();
  await browserPage.getByRole("tab", { name: "グループ", exact: true }).click();
  for (const group of expectedGroups) await expectGroupState(group);
  const graphBeforeRejectedSelections = await readGroupStates(5);
  const cycleCandidate = groupButtonById(g1.groupId);
  const depthCandidate = groupButtonById(g5.groupId);
  const addMembersButton = groupsPanel.getByRole("button", {
    name: "member を追加",
  });
  const createGroupButton = groupsPanel.getByRole("button", {
    name: "グループ作成",
  });
  await browserPage.keyboard.press("Escape");
  await groupButtonById(g2.groupId).click();
  await expect(cycleCandidate).toBeDisabled();
  await expect(depthCandidate).toBeEnabled();
  await expect(addMembersButton).toBeDisabled();

  // chain末端g4では、独立g5の追加がroot g1から深さ5になるためdisabledになる。
  await browserPage.keyboard.press("Escape");
  await groupButtonById(g4.groupId).click();
  await expect(cycleCandidate).toBeDisabled();
  await expect(depthCandidate).toBeDisabled();
  await expect(addMembersButton).toBeDisabled();

  // 新規wrapper作成でも、leaf g4は選択可能だが深さ4のroot g1は拒否される。
  await browserPage.keyboard.press("Escape");
  await groupButtonById(g4.groupId).click({ modifiers: ["Shift"] });
  await expect(createGroupButton).toBeEnabled();
  await browserPage.keyboard.press("Escape");
  await groupButtonById(g1.groupId).click({ modifiers: ["Shift"] });
  await expect(createGroupButton).toBeDisabled();
  expect(await readGroupStates(5)).toEqual(graphBeforeRejectedSelections);
  await expect(saveButton).toBeDisabled();

  // invalid選択後もcurrent stateはclean baselineから増減しない。
  const currentState = readCurrentPageDocument(taskId, taskPageId);
  expect(currentState.boxes).toEqual(expectedSavedBoxes);
  expect(currentState.groups).toEqual(expectedGroups);
  expect(currentState.edges).toEqual([]);
});

test("VLM候補を表示・確認・適用・保存できる", async ({ page: browserPage }) => {
  // loading中の連打防止を観測できるよう、VLM responseを明示的なgateで保留する。
  let releaseVlmResponse: () => void = () => {};
  const vlmResponseGate = new Promise<void>((resolve) => {
    releaseVlmResponse = resolve;
  });
  const vlmRequests: VlmGraphTypeCandidateRequest[] = [];
  // prompt previewは対象nodeと選択可能typeを固定し、request/response/UIの対応を比較する。
  const promptTarget: VlmGraphTypeCandidateResponse["promptPreview"]["target"] =
    {
      kind: "group",
      groupId: "group-section",
      groupNode: {
        nodeType: "group",
        groupId: "group-section",
        label: "group-section",
        xyxyInCrop: [0, 0, 1, 1],
        memberBoxIds: ["box-left", "box-right"],
      },
      memberNodes: [
        {
          nodeType: "box",
          boxId: "box-left",
          label: "box-left",
          xyxyInCrop: [0.1, 0.2, 0.4, 0.7],
          text: "Left column",
          categoryNames: ["Main text"],
        },
        {
          nodeType: "box",
          boxId: "box-right",
          label: "box-right",
          xyxyInCrop: [0.6, 0.2, 0.9, 0.7],
          text: "Right column",
          categoryNames: ["Photo", "Illustration"],
        },
      ],
    };
  const promptTypeOptions = groupTypesTestData.map((type) => ({
    id: type.id,
    name: type.name,
    descriptionMarkdown: type.descriptionMarkdown,
  }));
  const vlmResponse: VlmGraphTypeCandidateResponse = {
    candidate: {
      typeIds: [groupTypesTestData[1].id],
      typeName: null,
      confidence: 0.73,
      reason: "The boxes form one visual cluster.",
      rawText: '{"typeIds":["e2e-cluster"]}',
    },
    promptPreview: {
      imageDataUrl: promptPreviewImageDataUrl,
      systemPrompt: "Choose graph types from the supplied options.",
      userPrompt: "Classify group-section from the cropped document image.",
      target: promptTarget,
      typeOptions: promptTypeOptions,
    },
  };
  // 実providerには接続せず、UIから届いたrequestを保存してgate解放後に成功responseを返す。
  await browserPage.route(
    "**/api/tasks/*/pages/*/vlm/graph-type-candidates",
    async (route) => {
      const request = route.request();
      const body = request.postDataJSON() as VlmGraphTypeCandidateRequest;
      vlmRequests.push(body);
      await vlmResponseGate;
      await route.fulfill({ status: 200, json: vlmResponse });
    },
  );

  // graph付きの保存済みページでgroup-sectionをVLM判定対象にする。
  await openDocumentTaskPage({
    browserPage,
    documentTitle: documentTestData.title,
  });
  const stage = await openDocumentAnnotationPage({
    browserPage,
    pageFileName: documentTestData.pageFileNames[0],
  });
  await browserPage
    .getByRole("button", { name: "グラフ", exact: true })
    .click();
  await browserPage.getByRole("tab", { name: "グループ", exact: true }).click();
  const groupsPanel = browserPage.locator("#graph-panel-groups");
  const { taskId, taskPageId } = await annotationPageIds(browserPage);
  const groupSectionButton = groupButtonByIdLocator({
    browserPage,
    groupId: "group-section",
  });
  await groupSectionButton.click();
  const candidateButton = groupsPanel.getByRole("button", {
    name: "VLM で type 候補を取得",
  });
  await expect(candidateButton).toBeEnabled();

  // response待ちはbuttonがdisabledになり、利用者の連打をactionability境界で防ぐ。
  await candidateButton.click();
  await expect.poll(() => vlmRequests.length).toBe(1);
  await expect(candidateButton).toBeDisabled();
  await expect(
    groupsPanel
      .getByRole("status")
      .filter({ hasText: "VLM で type 候補を取得" }),
  ).toBeVisible();
  expect(vlmRequests).toHaveLength(1);
  expect(vlmRequests[0]).toMatchObject({
    target: { kind: "group", groupId: "group-section" },
    imageWidth: documentTestData.imageWidth,
    imageHeight: documentTestData.imageHeight,
    groups: annotationGroupsTestData,
    edges: annotationEdgesTestData,
  });
  const vlmRequest = vlmRequests[0];
  if (vlmRequest === undefined || !("boxes" in vlmRequest)) {
    throw new Error("Expected a local graph VLM request.");
  }
  expect(canonicalBoxes(vlmRequest.boxes)).toEqual(
    canonicalBoxes(annotationBoxesTestData),
  );
  releaseVlmResponse();

  // type、confidence、reasonを表示し、候補取得操作も再び可能になる。
  const candidateResult = groupsPanel
    .getByRole("status")
    .filter({ hasText: vlmResponse.candidate.reason });
  await expect(candidateResult).toContainText(groupTypesTestData[1].name);
  await expect(candidateResult).toContainText("73%");
  await expect(candidateResult).toContainText(vlmResponse.candidate.reason);
  await expect(candidateButton).toBeEnabled();

  // prompt previewの全フィールを確認し、Escapeと閉じるbuttonの両方で閉じられる。
  const promptDetailsButton = candidateResult.getByRole("button", {
    name: "（詳細を表示）",
  });
  const promptDialog = browserPage.getByRole("dialog", {
    name: "Prompt preview",
  });
  await promptDetailsButton.click();
  await expect(promptDialog).toBeVisible();
  const promptImage = promptDialog.getByRole("img", { name: "Crop 画像" });
  await expect(promptImage).toHaveAttribute(
    "src",
    vlmResponse.promptPreview.imageDataUrl,
  );
  await expect
    .poll(
      async () =>
        await promptImage.evaluate((image: HTMLImageElement) => ({
          width: image.naturalWidth,
          height: image.naturalHeight,
        })),
    )
    .toEqual({ width: 1, height: 1 });
  await expect(
    promptDialog.getByRole("textbox", { name: "Crop 画像" }),
  ).toHaveValue(vlmResponse.promptPreview.imageDataUrl);
  await expect(
    promptDialog.getByRole("textbox", { name: "System prompt" }),
  ).toHaveValue(vlmResponse.promptPreview.systemPrompt);
  await expect(
    promptDialog.getByRole("textbox", { name: "User prompt" }),
  ).toHaveValue(vlmResponse.promptPreview.userPrompt);
  await expect(
    promptDialog.getByRole("textbox", { name: "Prompt metadata" }),
  ).toHaveValue(
    JSON.stringify(
      { target: promptTarget, typeOptions: promptTypeOptions },
      null,
      2,
    ),
  );
  await browserPage.keyboard.press("Escape");
  await expect(promptDialog).toBeHidden();
  await promptDetailsButton.click();
  await expect(promptDialog).toBeVisible();
  await promptDialog.getByRole("button", { name: "閉じる" }).click();
  await expect(promptDialog).toBeHidden();

  // 候補の適用でgroup typeを更新し、current stateへ保存する。
  await candidateResult.getByRole("button", { name: "候補を適用" }).click();
  const sectionTypeCheckbox = groupsPanel.getByRole("checkbox", {
    name: groupTypesTestData[0].name,
  });
  const clusterTypeCheckbox = groupsPanel.getByRole("checkbox", {
    name: groupTypesTestData[1].name,
  });
  await expect(sectionTypeCheckbox).not.toBeChecked();
  await expect(clusterTypeCheckbox).toBeChecked();
  const expectedGroupSection: AnnotationGraphGroup = {
    ...annotationGroupsTestData[0],
    groupTypeIds: [groupTypesTestData[1].id],
  };
  const expectedGroups = [expectedGroupSection, annotationGroupsTestData[1]];
  const changedGroupState =
    await groupSectionButton.getAttribute("data-group-state");
  expect(JSON.parse(changedGroupState ?? "null") as unknown).toEqual(
    expectedGroupSection,
  );
  const saveButton = browserPage.getByRole("button", { name: "保存" });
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
  const savePayload = JSON.parse(
    saveResponse.request().postData() ?? "null",
  ) as AnnotationSaveRequest;
  expect(savePayload.contractVersion).toBe(2);
  expect(savePayload.baseStateVersion).toEqual(expect.any(Number));
  expect(savePayload.groups).toEqual(expectedGroups);
  expect(projectSamePageRelations(taskPageId, savePayload.relations)).toEqual(
    annotationEdgesTestData,
  );
  await expect(saveButton).toBeDisabled();

  // reload後も適用したtypeがUIとDB current stateの両方から復元される。
  await browserPage.reload();
  await expect(stage).toHaveAttribute("aria-busy", "false");
  await browserPage
    .getByRole("button", { name: "グラフ", exact: true })
    .click();
  await browserPage.getByRole("tab", { name: "グループ", exact: true }).click();
  await groupSectionButton.click();
  await expect(sectionTypeCheckbox).not.toBeChecked();
  await expect(clusterTypeCheckbox).toBeChecked();
  const restoredGroupState =
    await groupSectionButton.getAttribute("data-group-state");
  expect(JSON.parse(restoredGroupState ?? "null") as unknown).toEqual(
    expectedGroupSection,
  );
  const currentState = readCurrentPageDocument(taskId, taskPageId);
  expect(currentState.groups).toEqual(expectedGroups);
  expect(currentState.edges).toEqual(annotationEdgesTestData);
});

test("VLM失敗後に再試行しstale candidateを残さない", async ({
  page: browserPage,
}) => {
  // 旧targetの遅延responseと新targetのresponse順を逆転させ、stale結果の破棄を再現する。
  let releaseStaleResponse: () => void = () => {};
  const staleResponseGate = new Promise<void>((resolve) => {
    releaseStaleResponse = resolve;
  });
  const successfulResponse: VlmGraphTypeCandidateResponse = {
    candidate: {
      typeIds: [groupTypesTestData[1].id],
      typeName: null,
      confidence: 0.82,
      reason: "Both boxes belong to the same section.",
      rawText: '{"typeIds":["e2e-cluster"]}',
    },
    promptPreview: {
      imageDataUrl: promptPreviewImageDataUrl,
      systemPrompt: "Choose a graph type.",
      userPrompt: "Classify group-section.",
      target: {
        kind: "group",
        groupId: "group-section",
        groupNode: {
          nodeType: "group",
          groupId: "group-section",
          label: "group-section",
          xyxyInCrop: [0, 0, 1, 1],
          memberBoxIds: ["box-left", "box-right"],
        },
        memberNodes: [
          {
            nodeType: "box",
            boxId: "box-left",
            label: "box-left",
            xyxyInCrop: [0.1, 0.2, 0.4, 0.7],
            text: "Left column",
            categoryNames: ["Main text"],
          },
          {
            nodeType: "box",
            boxId: "box-right",
            label: "box-right",
            xyxyInCrop: [0.6, 0.2, 0.9, 0.7],
            text: "Right column",
            categoryNames: ["Photo", "Illustration"],
          },
        ],
      },
      typeOptions: groupTypesTestData.map((type) => ({
        id: type.id,
        name: type.name,
        descriptionMarkdown: type.descriptionMarkdown,
      })),
    },
  };
  const vlmRequests: VlmGraphTypeCandidateRequest[] = [];
  // request番号ごとにnetwork例外・JSON/non-JSON 5xx・不正shape・成功・stale成功を返すfailure matrix。
  await browserPage.route(
    "**/api/tasks/*/pages/*/vlm/graph-type-candidates",
    async (route) => {
      const requestNumber = vlmRequests.push(
        route.request().postDataJSON() as VlmGraphTypeCandidateRequest,
      );
      if (requestNumber === 1) {
        await route.abort("failed");
        return;
      }
      if (requestNumber === 2) {
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({
            error: {
              code: "vlm_unavailable",
              reason: "VLM service is temporarily unavailable.",
            },
          }),
        });
        return;
      }
      if (requestNumber === 3) {
        await route.fulfill({
          status: 503,
          contentType: "text/plain",
          body: "upstream unavailable",
        });
        return;
      }
      if (requestNumber === 4) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            candidate: {
              typeIds: groupTypesTestData[1].id,
              confidence: "high",
            },
            promptPreview: null,
          }),
        });
        return;
      }
      if (requestNumber === 6) await staleResponseGate;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          requestNumber === 6
            ? {
                ...successfulResponse,
                candidate: {
                  ...successfulResponse.candidate,
                  reason: "This late response must be ignored.",
                },
              }
            : requestNumber === 7
              ? {
                  ...successfulResponse,
                  candidate: {
                    ...successfulResponse.candidate,
                    reason: "This is the current target candidate.",
                  },
                }
              : successfulResponse,
        ),
      });
    },
  );

  await openDocumentTaskPage({
    browserPage,
    documentTitle: documentTestData.title,
  });
  await openDocumentAnnotationPage({
    browserPage,
    pageFileName: documentTestData.pageFileNames[0],
  });
  await browserPage
    .getByRole("button", { name: "グラフ", exact: true })
    .click();
  await browserPage.getByRole("tab", { name: "グループ", exact: true }).click();
  const groupsPanel = browserPage.locator("#graph-panel-groups");
  const groupSectionButton = groupButtonByIdLocator({
    browserPage,
    groupId: "group-section",
  });
  const groupNestedButton = groupButtonByIdLocator({
    browserPage,
    groupId: "group-nested",
  });
  await groupSectionButton.click();
  const candidateButton = groupsPanel.getByRole("button", {
    name: "VLM で type 候補を取得",
  });
  const expectFailedAttempt = async (
    requestNumber: number,
    expectedMessage: string,
  ): Promise<void> => {
    await expect(candidateButton).toBeEnabled();
    await candidateButton.click();
    await expect.poll(() => vlmRequests.length).toBe(requestNumber);
    await expect(
      groupsPanel.getByRole("status").filter({ hasText: expectedMessage }),
    ).toBeVisible();
    await expect(
      groupsPanel
        .getByRole("status")
        .filter({ hasText: "VLM で type 候補を取得" }),
    ).toHaveCount(0);
    await expect(candidateButton).toBeEnabled();
    await expect(
      groupsPanel.getByRole("button", { name: "候補を適用" }),
    ).toHaveCount(0);
  };

  // network例外後もloadingから復帰し、同じtargetで再試行できる。
  await expectFailedAttempt(1, "VLM 候補の取得に失敗しました。");

  // non-2xxのerror envelopeはreasonを表示し、再試行を妨げない。
  await expectFailedAttempt(2, "VLM service is temporarily unavailable.");

  // non-JSONのerror responseは共通メッセージへfallbackし、再試行を妨げない。
  await expectFailedAttempt(3, "VLM 候補の取得に失敗しました。");

  // 2xxでも型が不正なexternal responseを成功候補として表示しない。
  await expectFailedAttempt(4, "VLM 候補の取得に失敗しました。");

  // 5回目の有効なresponseで候補を表示し、全試行が同じtargetだったことを確認する。
  await candidateButton.click();
  await expect.poll(() => vlmRequests.length).toBe(5);
  const candidateResult = groupsPanel
    .getByRole("status")
    .filter({ hasText: "Both boxes belong to the same section." });
  await expect(candidateResult).toContainText(groupTypesTestData[1].name);
  await expect(candidateResult).toContainText("82%");
  await expect(candidateButton).toBeEnabled();
  expect(vlmRequests.map((request) => request.target)).toEqual([
    { kind: "group", groupId: "group-section" },
    { kind: "group", groupId: "group-section" },
    { kind: "group", groupId: "group-section" },
    { kind: "group", groupId: "group-section" },
    { kind: "group", groupId: "group-section" },
  ]);

  // targetをgroup-nestedへ切り替えると旧候補は消え、未適用なのでdirtyにならない。
  await browserPage.keyboard.press("Escape");
  await groupNestedButton.click();
  await expect(candidateResult).toHaveCount(0);
  await expect(
    groupsPanel.getByRole("button", { name: "候補を適用" }),
  ).toHaveCount(0);
  await expect(candidateButton).toBeEnabled();
  const selectedNestedState =
    await groupNestedButton.getAttribute("data-group-state");
  expect(JSON.parse(selectedNestedState ?? "null") as unknown).toEqual(
    annotationGroupsTestData[1],
  );

  // group-nestedの遅延response待ち中に別targetへ切り替え、新targetの候補を先に取得する。
  await candidateButton.click();
  await expect.poll(() => vlmRequests.length).toBe(6);
  await expect(candidateButton).toBeDisabled();
  await browserPage.keyboard.press("Escape");
  await groupSectionButton.click();
  await candidateButton.click();
  await expect.poll(() => vlmRequests.length).toBe(7);
  const newTargetResult = groupsPanel
    .getByRole("status")
    .filter({ hasText: "This is the current target candidate." });
  await expect(newTargetResult).toContainText(groupTypesTestData[1].name);
  await expect(newTargetResult).toContainText("82%");

  // 新候補の後で旧responseを解放しても、新targetの候補stateを上書きしない。
  const staleResponsePromise = browserPage.waitForResponse((response) => {
    if (
      response.request().method() !== "POST" ||
      !new URL(response.url()).pathname.endsWith("/vlm/graph-type-candidates")
    )
      return false;
    const requestBody = response
      .request()
      .postDataJSON() as VlmGraphTypeCandidateRequest;
    return (
      requestBody.target.kind === "group" &&
      requestBody.target.groupId === "group-nested"
    );
  });
  releaseStaleResponse();
  const staleResponse = await staleResponsePromise;
  expect(staleResponse.status()).toBe(200);
  await expect(staleResponse.finished()).resolves.toBeNull();
  // response bodyの読取とSvelte state反映まで進め、解放前から成立していた表示だけで通過させない。
  await browserPage.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  await expect(
    groupsPanel
      .getByRole("status")
      .filter({ hasText: "This late response must be ignored." }),
  ).toHaveCount(0);
  await expect(newTargetResult).toBeVisible();
  await expect(
    groupsPanel.getByRole("button", { name: "候補を適用" }),
  ).toHaveCount(1);
  await expect(
    groupsPanel.getByRole("button", { name: "（詳細を表示）" }),
  ).toHaveCount(1);
  await expect(candidateButton).toBeEnabled();
  expect(vlmRequests[5]?.target).toEqual({
    kind: "group",
    groupId: "group-nested",
  });
  expect(vlmRequests[6]?.target).toEqual({
    kind: "group",
    groupId: "group-section",
  });
  await expect(
    browserPage.getByRole("button", { name: "保存" }),
  ).toBeDisabled();
});

test("四隅のハンドルで矩形をリサイズできる", async ({ page: browserPage }) => {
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
