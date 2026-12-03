import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { basePath } from "../src/lib/server/base-path.js";
import { getDatabase } from "../src/lib/server/db";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { expect, test } from "./fixtures/playwright-test";
import {
  annotationRoot,
  candidateRoot,
  importSourceTestData,
} from "./fixtures/imports";
import { documentTestData } from "./fixtures/document";
import {
  openDocumentAnnotationPage,
  openDocumentTaskPage,
} from "./utils/annotation-board";

// 未登録ラベルで自動保存に失敗しても候補を表示し、共有JSONを修正して読み直せる。
test("共有JSONの更新を読み直し、未知ラベルの候補は表示して保存時にエラーを出す", async ({
  page,
}) => {
  const path = join(candidateRoot, documentTestData.folderName, "003.json");
  const original = readFileSync(path, "utf8");
  try {
    writeFileSync(
      path,
      JSON.stringify({
        boxes: [
          {
            boxId: "unknown-box",
            xyxyNormalized: [0.2, 0.2, 0.8, 0.7],
            categoryIds: ["unregistered-label"],
            text: "Shared candidate version one",
          },
        ],
      }),
    );
    await openDocumentTaskPage({
      browserPage: page,
      documentTitle: documentTestData.title,
    });
    const stage = await openDocumentAnnotationPage({
      browserPage: page,
      pageFileName: "003.png",
    });
    await page.getByRole("checkbox", { name: "プレビュー" }).uncheck();
    const saveResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname.endsWith("/annotations"),
    );
    await page
      .getByRole("combobox", { name: "ロード元" })
      .selectOption(importSourceTestData.id);
    const dialog = page.getByRole("dialog").filter({
      has: page.getByRole("heading", {
        name: "候補を作業ページに保存しますか？",
      }),
    });
    await expect(dialog).not.toBeVisible();
    await expect(stage).toHaveAttribute("aria-busy", "false");
    const boxList = page.getByRole("list", { name: "矩形" });
    await expect(boxList).toContainText("unregistered-label");
    await expect(boxList).toContainText("Shared candidate version one");
    expect((await saveResponse).status()).toBe(400);
    await expect(
      page.getByText(messagesByLocale.ja.unknownAnnotationCategories, {
        exact: true,
      }),
    ).toBeVisible();
    await expect(boxList).toContainText("Shared candidate version one");
    await expect(
      page.getByRole("button", { name: "保存", exact: true }),
    ).toBeEnabled();
    expect(
      getDatabase()
        .query(
          "SELECT COUNT(*) AS count FROM sqlite_master WHERE name = 'annotation_import_snapshots'",
        )
        .get(),
    ).toEqual({ count: 0 });
    expect(
      getDatabase()
        .query(
          "SELECT COUNT(*) AS count FROM annotation_categories WHERE id = 'unregistered-label'",
        )
        .get(),
    ).toEqual({ count: 0 });

    // 共有JSONを修正して未保存ページを読み直すと、修正済みの候補を自動保存する。
    writeFileSync(
      path,
      JSON.stringify({
        boxes: [
          {
            boxId: "known-box",
            xyxyNormalized: [0.2, 0.2, 0.8, 0.7],
            categoryIds: ["cat-title"],
            text: "Shared candidate version two",
          },
        ],
      }),
    );
    page.once("dialog", (browserDialog) => browserDialog.accept());
    const retryResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname.endsWith("/annotations"),
    );
    await page.reload();
    expect((await retryResponse).status()).toBe(200);
    await expect(dialog).not.toBeVisible();
    await expect(boxList).toContainText("Shared candidate version two");
    await expect(
      page.getByRole("button", { name: "保存", exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByText("保存しました。", { exact: true }),
    ).toBeVisible();
    const navigationResponse = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith("/api/activity/navigation"),
    );
    await page.goto(`${basePath}/tasks`);
    expect((await navigationResponse).status()).toBe(204);
  } finally {
    writeFileSync(path, original);
  }
});

test("ルート直下の候補元を検出し、保存の通信失敗後も再試行してドロップダウンから選べる", async ({
  page,
}) => {
  const db = getDatabase();
  db.query(
    "UPDATE users SET role='admin' WHERE login_id='playwright-auth-user'",
  ).run();
  try {
    const navigation = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith("/api/activity/navigation"),
    );
    await page.goto(`${basePath}/admin/import-sources`);
    expect((await navigation).status()).toBe(204);
    const field = page.getByLabel("アノテーションルートフォルダ", {
      exact: true,
    });
    const save = page.getByRole("button", { name: "保存", exact: true });
    await expect(field).toHaveValue(annotationRoot);
    await page.route(
      /\/admin\/import-sources\?\/save$/,
      async (route) => {
        await route.abort("failed");
      },
      { times: 1 },
    );
    await save.click();
    await expect(page.getByRole("status")).toHaveText(
      messagesByLocale.ja.saveFailed,
    );
    await expect(save).toBeEnabled();
    await save.click();
    await expect(page.getByRole("status")).toHaveText(
      messagesByLocale.ja.saveSucceeded,
    );
    await expect(
      page.getByRole("list", { name: "ロード元", exact: true }),
    ).toContainText(importSourceTestData.name);
    await field.fill(join(annotationRoot, "missing"));
    await save.click();
    await expect(page.getByRole("status")).toHaveText(
      messagesByLocale.ja.invalidCandidateDirectory,
    );
    await expect(save).toBeEnabled();
    expect(
      db
        .query(
          "SELECT value FROM app_settings WHERE key='annotation_root_directory'",
        )
        .get(),
    ).toEqual({ value: annotationRoot });

    // 追加した候補元はDB登録なしで次の編集画面に現れる。
    mkdirSync(join(annotationRoot, "new-model", "nested"), { recursive: true });
    db.query(
      "UPDATE users SET role='annotator' WHERE login_id='playwright-auth-user'",
    ).run();
    await openDocumentTaskPage({
      browserPage: page,
      documentTitle: documentTestData.title,
    });
    await openDocumentAnnotationPage({
      browserPage: page,
      pageFileName: documentTestData.pageFileNames[0],
    });
    const sources = page.getByRole("combobox", {
      name: "ロード元",
      exact: true,
    });
    await expect(
      sources.getByRole("option", { name: "new-model", exact: true }),
    ).toHaveCount(0);
    const newModelDirectory = join(
      annotationRoot,
      "new-model",
      documentTestData.folderName,
    );
    mkdirSync(newModelDirectory, { recursive: true });
    writeFileSync(
      join(newModelDirectory, "001.json"),
      JSON.stringify({ boxes: [] }),
    );
    await page.reload();
    await expect(
      sources.getByRole("option", { name: "new-model", exact: true }),
    ).toHaveCount(1);
    await expect(
      sources.getByRole("option", {
        name: importSourceTestData.name,
        exact: true,
      }),
    ).toHaveCount(1);
    await expect(
      sources.getByRole("option", { name: "nested", exact: true }),
    ).toHaveCount(0);
    await sources.selectOption("new-model");
    await expect(sources).toHaveValue("new-model");
  } finally {
    db.query(
      "UPDATE users SET role='annotator' WHERE login_id='playwright-auth-user'",
    ).run();
  }
});
