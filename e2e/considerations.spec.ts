import { expect, test } from "./fixtures/playwright-test";
import { documentTestData } from "./fixtures/document";
import { authenticationUserTestData } from "./fixtures/authentication";
import { getDatabase } from "../src/lib/server/db";
import { basePath } from "../src/lib/server/base-path.js";
import { createAnnotationTask, listTaskPages, listTasksForUser } from "../src/lib/server/repositories/tasks";
import { updateBoxConsideration } from "../src/lib/server/repositories/considerations";
import { retrieveTaskEditorState } from "../src/lib/server/repositories/task-state";
import { annotationPageIds, boxButtonById, openDocumentAnnotationPage, openDocumentTaskPage, stageClientPoint } from "./utils/annotation-board";

test("タスクの検討件数から絞り込み、URL・ページ送り・履歴・狭い画面でも条件を維持する", async ({ page }) => {
  const db = getDatabase();
  const task = listTasksForUser(authenticationUserTestData, db)[0];
  if (task === undefined) throw new Error("Expected the fixture task.");
  const taskPage = listTaskPages(task.id, authenticationUserTestData, db)[0];
  if (taskPage === undefined) throw new Error("Expected the fixture task page.");
  updateBoxConsideration(task.id, taskPage.id, "box-title", authenticationUserTestData, { memo: "元のタスクのメモ", baseFingerprint: "none" }, db);
  for (let index = 0; index < 50; index += 1) {
    db.query(`INSERT INTO annotation_nodes (annotation_task_page_id, node_type, node_id, node_order,
      x1_normalized, y1_normalized, x2_normalized, y2_normalized, confidence, consideration_memo, consideration_created_by_user_id, consideration_created_at)
      VALUES (?, 'box', ?, ?, 0.1, 0.075, 0.9, 0.175, 1, ?, ?, '2026-01-01T00:00:00.000Z')`).run(taskPage.id, `consideration-${index}`, 10 + index, `ページ送り用メモ ${index}`, authenticationUserTestData.id);
  }
  const emptyTaskId = createAnnotationTask({ documentId: task.documentId, assigneeUserId: authenticationUserTestData.id, startPage: 1, endPage: 1, dueAt: null, note: "未登録のタスク" }, { ...authenticationUserTestData, role: "admin" }, db);
  if (emptyTaskId === null) throw new Error("Expected an empty task.");

  // 件数は矩形単位で集計し、狭い画面では進捗の下に表示する。
  await page.goto(`${basePath}/tasks`);
  const count = page.getByRole("link", { name: "検討 51件", exact: true });
  await expect(count).toBeVisible();
  await expect(page.getByRole("cell", { name: "0件", exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(count).toBeVisible();
  await count.click();
  await expect(page).toHaveURL(`${basePath}/considerations?taskId=${task.id}`);
  const filter = page.getByRole("combobox", { name: "タスク", exact: true });
  const entries = page.getByRole("list", { name: "検討", exact: true }).getByRole("listitem");
  await expect(filter).toHaveValue(task.id);
  await expect(entries).toHaveCount(50);
  await page.getByRole("link", { name: "次", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`taskId=${task.id}`));
  await expect(page).toHaveURL(/page=2/);
  await expect(entries).toHaveCount(1);
  await page.reload();
  await expect(filter).toHaveValue(task.id);
  await expect(entries).toHaveCount(1);

  // 選択変更は先頭ページへ戻り、戻る操作では以前の条件とページを復元する。
  await filter.selectOption(emptyTaskId);
  await expect(page).toHaveURL(`${basePath}/considerations?taskId=${emptyTaskId}`);
  await expect(page.getByText("検討に登録された矩形はありません。", { exact: true })).toBeVisible();
  await page.goBack();
  await expect(filter).toHaveValue(task.id);
  await expect(entries).toHaveCount(1);
  await filter.selectOption("");
  await expect(page).toHaveURL(`${basePath}/considerations?taskId=`);
  await expect(filter).toHaveValue("");
  await expect(entries).toHaveCount(50);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("検討 (51)");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("完了済みタスクの検討メモを登録・編集・解除し、一覧から元の矩形を選択して開ける", async ({ page }) => {
  await openDocumentTaskPage({ browserPage: page, documentTitle: documentTestData.title });
  const stage = await openDocumentAnnotationPage({ browserPage: page, pageFileName: "001.png" });
  const ids = await annotationPageIds(page);
  getDatabase().query("UPDATE annotation_tasks SET workflow_status = 'reviewed' WHERE id = ?").run(ids.taskId);
  const originalState = retrieveTaskEditorState(ids.taskId, ids.taskPageId, authenticationUserTestData, getDatabase());
  await page.reload();
  await expect(stage).toHaveAttribute("aria-busy", "false");

  // 完了した注釈は編集せず、検討情報だけを共通の保存ボタンで保存する。
  await boxButtonById({ browserPage: page, boxId: "box-title" }).click();
  await expect(page.getByRole("textbox", { name: "テキスト", exact: true })).toHaveAttribute("readonly", "");
  await page.getByRole("button", { name: "検討に登録", exact: true }).click();
  const memo = page.getByRole("textbox", { name: "検討メモ", exact: true });
  await memo.fill("分類を後で相談する\n改行も保持する");
  const save = page.getByRole("button", { name: "保存", exact: true });
  await memo.press("Control+s");
  await expect(save).toBeDisabled();
  await expect(page.getByText("保存しました。", { exact: true })).toBeVisible();
  const registered = getDatabase().query<{ consideration_created_by_user_id: string; consideration_created_at: string }, [string]>("SELECT consideration_created_by_user_id, consideration_created_at FROM annotation_nodes WHERE annotation_task_page_id = ? AND node_type = 'box' AND node_id = 'box-title'").get(ids.taskPageId);
  expect(registered?.consideration_created_by_user_id).toBe(authenticationUserTestData.id);
  await expect.poll(() => getDatabase().query<{ count: number }, [string]>("SELECT COUNT(*) AS count FROM user_activity_logs WHERE event_code = 'annotation.consideration.updated' AND task_id = ?").get(ids.taskId)?.count).toBe(1);
  expect(retrieveTaskEditorState(ids.taskId, ids.taskPageId, authenticationUserTestData, getDatabase())).toEqual(originalState);
  await page.getByRole("button", { name: "すべて解除", exact: true }).click();

  // 一覧のリンクは登録した矩形を選択し、完了状態のままメモを追記できる。
  await page.getByRole("navigation", { name: "Primary navigation" }).getByRole("link", { name: "検討", exact: true }).click();
  const entry = page.getByRole("link").filter({ hasText: "分類を後で相談する" });
  await expect(entry).toContainText(authenticationUserTestData.displayName);
  await entry.click();
  await expect(memo).toHaveValue("分類を後で相談する\n改行も保持する");
  await memo.fill("検討メモを更新した");
  await save.click();
  await expect(save).toBeDisabled();
  expect(getDatabase().query("SELECT consideration_created_by_user_id, consideration_created_at FROM annotation_nodes WHERE annotation_task_page_id = ? AND node_type = 'box' AND node_id = 'box-title'").get(ids.taskPageId)).toEqual(registered);
  expect(getDatabase().query<{ workflow_status: string }, [string]>("SELECT workflow_status FROM annotation_tasks WHERE id = ?").get(ids.taskId)?.workflow_status).toBe("reviewed");
  await page.getByRole("button", { name: "検討の登録を解除", exact: true }).click();
  await save.click();
  await expect(save).toBeDisabled();
  await page.getByRole("navigation", { name: "Primary navigation" }).getByRole("link", { name: "検討", exact: true }).click();
  await expect(page.getByText("検討に登録された矩形はありません。", { exact: true })).toBeVisible();
});

test("未保存の矩形と検討メモを保存し、通信失敗後も再試行でき、矩形の削除を保存すると検討も消える", async ({ page }) => {
  await openDocumentTaskPage({ browserPage: page, documentTitle: documentTestData.title });
  const stage = await openDocumentAnnotationPage({ browserPage: page, pageFileName: "003.png" });
  const ids = await annotationPageIds(page);
  const center = await stageClientPoint({ stage, point: { x: 0.5, y: 0.5 } });
  await page.mouse.dblclick(center.x, center.y);
  const newBox = page.getByRole("list", { name: "矩形", exact: true }).getByRole("button");
  await newBox.click();
  const boxId = await newBox.getAttribute("data-box-id");
  if (boxId === null) throw new Error("The new box has no ID.");
  await page.getByRole("button", { name: "検討に登録", exact: true }).click();
  const memo = page.getByRole("textbox", { name: "検討メモ", exact: true });
  await memo.fill("保存に失敗しても残すメモ");
  await page.getByRole("navigation", { name: "Primary navigation" }).getByRole("link", { name: "検討", exact: true }).click();
  const unsaved = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "未保存の編集があります" }) });
  await expect(unsaved).toBeVisible();
  await unsaved.getByRole("button", { name: "キャンセル", exact: true }).click();
  await expect(memo).toHaveValue("保存に失敗しても残すメモ");
  let failFirst = true;
  await page.route(/\/boxes\/[^/]+\/consideration$/, async (route) => {
    if (failFirst) { failFirst = false; await route.abort("failed"); }
    else await route.continue();
  });
  const save = page.getByRole("button", { name: "保存", exact: true });
  await save.click();
  await expect(save).toBeEnabled();
  await expect(memo).toHaveValue("保存に失敗しても残すメモ");
  await expect(page.getByRole("status").filter({ hasText: "検討メモを保存できませんでした。再試行してください。" })).toBeVisible();
  await save.click();
  await expect(save).toBeDisabled();
  await expect.poll(() => getDatabase().query<{ count: number }, [string]>("SELECT COUNT(*) AS count FROM annotation_nodes WHERE annotation_task_page_id = ? AND consideration_memo IS NOT NULL").get(ids.taskPageId)?.count).toBe(1);

  // 削除を保存する前のUndoはメモも戻し、削除を保存した後は一覧からも消える。
  await newBox.click();
  await page.keyboard.press("Delete");
  await expect(newBox).toHaveCount(0);
  await page.getByRole("button", { name: "元に戻す", exact: true }).click();
  await boxButtonById({ browserPage: page, boxId }).click();
  await expect(memo).toHaveValue("保存に失敗しても残すメモ");
  await page.keyboard.press("Delete");
  await save.click();
  await expect(save).toBeDisabled();
  await expect.poll(() => getDatabase().query<{ count: number }, [string]>("SELECT COUNT(*) AS count FROM annotation_nodes WHERE annotation_task_page_id = ? AND consideration_memo IS NOT NULL").get(ids.taskPageId)?.count).toBe(0);
});
