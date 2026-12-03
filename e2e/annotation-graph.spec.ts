import { expect, test } from "./fixtures/playwright-test";
import { annotationBoxesTestData, annotationEdgesTestData, annotationGroupsTestData } from "./fixtures/annotations";
import { documentTestData } from "./fixtures/document";
import { groupTypesTestData, relationTypesTestData } from "./fixtures/graph-types";
import type { AnnotationBox, AnnotationGraphEdge, AnnotationGraphGroup, AnnotationGraphNode, AnnotationSaveRequest } from "../src/lib/types/domain";
import { boxButtonById, edgeButtonByEndpoints, groupButtonById as groupButtonByIdLocator, annotationPageIds, openDocumentAnnotationPage, openDocumentTaskPage } from "./utils/annotation-board";
import { projectSamePageRelations } from "../src/lib/annotation/relation-conversion";
import { canonicalBoxes, readCurrentPageDocument } from "./utils/annotation-state";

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
  const saveButton = browserPage.getByRole("button", { name: "保存", exact: true });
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
  const saveButton = browserPage.getByRole("button", { name: "保存", exact: true });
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
  const saveButton = browserPage.getByRole("button", { name: "保存", exact: true });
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
  const saveButton = browserPage.getByRole("button", { name: "保存", exact: true });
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
