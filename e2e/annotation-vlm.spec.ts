import { expect, test } from "./fixtures/playwright-test";
import { annotationBoxesTestData, annotationEdgesTestData, annotationGroupsTestData } from "./fixtures/annotations";
import { documentTestData } from "./fixtures/document";
import { groupTypesTestData } from "./fixtures/graph-types";
import type { AnnotationGraphGroup, AnnotationSaveRequest, VlmGraphTypeCandidateRequest, VlmGraphTypeCandidateResponse } from "../src/lib/types/domain";
import { groupButtonById as groupButtonByIdLocator, annotationPageIds, openDocumentAnnotationPage, openDocumentTaskPage } from "./utils/annotation-board";
import { projectSamePageRelations } from "../src/lib/annotation/relation-conversion";
import { canonicalBoxes, readCurrentPageDocument } from "./utils/annotation-state";

// PNGのIHDR/IDATをデコードし、1×1・8-bit grayscale+alpha・不透明黒と確認した最小fixture。
// prompt previewの画像表示だけを検証し、実際のcrop内容には依存させない。
const promptPreviewImageDataUrl =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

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
    browserPage.getByRole("button", { name: "保存", exact: true }),
  ).toBeDisabled();
});
