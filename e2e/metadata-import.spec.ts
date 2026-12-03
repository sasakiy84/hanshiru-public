import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { basePath } from "../src/lib/server/base-path.js";
import { getDatabase } from "../src/lib/server/db";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { test as base, expect } from "./fixtures/playwright-test";
import { documentTestData } from "./fixtures/document";
import type { Page } from "@playwright/test";

const test = base.extend<{ metadataDirectory: string }>({
  metadataDirectory: async ({}, use) => {
    const directory = mkdtempSync(
      join(tmpdir(), "hanshiru-import-confirmation-e2e-"),
    );
    const db = getDatabase();
    db.query(
      "UPDATE users SET role='admin' WHERE login_id='playwright-auth-user'",
    ).run();
    writeMetadata(directory);
    try {
      await use(directory);
    } finally {
      db.query(
        "UPDATE users SET role='annotator' WHERE login_id='playwright-auth-user'",
      ).run();
      rmSync(directory, { recursive: true, force: true });
    }
  },
});

function writeMetadata(
  directory: string,
  changed = true,
  title = "Reviewed textbook",
): void {
  const metadata = join(directory, "metadata");
  const folder = join(metadata, documentTestData.folderName);
  mkdirSync(folder, { recursive: true });
  const documents: Array<{ folderName: string; title: string; creator: string; collectionName: string; documentType: string; thumbnailFileName: string }> = [
    {
      folderName: documentTestData.folderName,
      title: changed ? title : documentTestData.title,
      creator: changed ? "Reviewed author" : "",
      collectionName: "e2e",
      documentType: "image",
      thumbnailFileName: "001.png",
    },
  ];
  writeFileSync(
    join(folder, "metadata.json"),
    JSON.stringify({
      pages: changed
        ? [
            { fileName: "001.png", pageOrder: 3 },
            { fileName: "002.png", pageOrder: 2 },
            { fileName: "new.png", pageOrder: 5 },
          ]
        : documentTestData.pageFileNames.map((fileName, index) => ({
            fileName,
            pageOrder: index + 1,
          })),
    }),
  );
  if (changed) {
    mkdirSync(join(metadata, "new-textbook"), { recursive: true });
    documents.push({
      folderName: "new-textbook",
      title: "New textbook",
      creator: "",
      collectionName: "e2e",
      documentType: "image",
      thumbnailFileName: "001.jpeg",
    });
    writeFileSync(
      join(metadata, "new-textbook", "metadata.json"),
      JSON.stringify({
        pages: [{ fileName: "001.jpeg" }, { fileName: "002.jpeg" }],
      }),
    );
  }
  writeFileSync(
    join(metadata, "all-documents.json"),
    JSON.stringify({ documents }),
  );
}

async function openSettings(page: Page, directory: string): Promise<void> {
  const navigation = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/activity/navigation"),
  );
  await page.goto(`${basePath}/admin/settings`);
  expect((await navigation).status()).toBe(204);
  await page
    .getByLabel("metadata URL / ディレクトリ", { exact: true })
    .fill(directory);
}
function storedTitle(): unknown {
  return getDatabase()
    .query("SELECT title FROM documents WHERE folder_name=?")
    .get(documentTestData.folderName);
}

test("変更件数・フォルダ名・項目を確認し、キャンセル後も確認してから取り込める", async ({
  page,
  metadataDirectory,
}) => {
  await openSettings(page, metadataDirectory);
  const inspect = page.getByRole("button", {
    name: "metadata を取り込む",
    exact: true,
  });
  await inspect.click();
  const dialog = page.getByRole("dialog", {
    name: "メタデータの取り込み内容",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  const cancel = dialog.getByRole("button", {
    name: "キャンセル",
    exact: true,
  });
  await expect(cancel).toBeFocused();
  const counts = dialog.getByRole("table", {
    name: "メタデータの取り込み内容",
    exact: true,
  });
  await expect(
    counts
      .getByRole("row")
      .filter({
        has: page.getByRole("rowheader", { name: "文書", exact: true }),
      })
      .getByRole("cell"),
  ).toHaveText(["1", "1", "0", "0"]);
  await expect(
    counts
      .getByRole("row")
      .filter({
        has: page.getByRole("rowheader", { name: "ページ", exact: true }),
      })
      .getByRole("cell"),
  ).toHaveText(["3", "1", "1", "2"]);
  await dialog.getByText(documentTestData.folderName, { exact: true }).click();
  const fields = dialog.getByRole("table", {
    name: `${documentTestData.folderName} 文書の項目`,
    exact: true,
  });
  await expect(
    fields
      .getByRole("row")
      .filter({
        has: page.getByRole("rowheader", { name: "タイトル", exact: true }),
      })
      .getByRole("cell"),
  ).toHaveText([documentTestData.title, "Reviewed textbook"]);
  const pages = dialog.getByRole("table", {
    name: `${documentTestData.folderName} ページの追加・表示順`,
    exact: true,
  });
  await expect(
    pages
      .getByRole("row")
      .filter({
        has: page.getByRole("rowheader", { name: "001.png", exact: true }),
      })
      .getByRole("cell"),
  ).toHaveText(["更新", "1", "3"]);
  expect(storedTitle()).toEqual({ title: documentTestData.title });
  await cancel.click();
  await expect(dialog).not.toBeVisible();
  await expect(inspect).toBeFocused();
  expect(storedTitle()).toEqual({ title: documentTestData.title });

  // 再確認後に更新を実行する。処理中の二重送信とキャンセルを防ぐ。
  await inspect.click();
  await expect(dialog).toBeVisible();
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    /\/admin\/settings\?\/importMetadata$/,
    async (route) => {
      await held;
      await route.continue();
    },
    { times: 1 },
  );
  const confirm = dialog.getByRole("button", {
    name: "取り込みを実行",
    exact: true,
  });
  try {
    await confirm.click();
    await expect(confirm).toBeDisabled();
    await expect(cancel).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeVisible();
  } finally { release(); }
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole("status")).toContainText("取り込みました");
  expect(storedTitle()).toEqual({ title: "Reviewed textbook" });
  expect(
    getDatabase().query("SELECT COUNT(*) AS count FROM documents").get(),
  ).toEqual({ count: 2 });
  expect(
    getDatabase().query("SELECT COUNT(*) AS count FROM document_pages").get(),
  ).toEqual({ count: 7 });
  await inspect.click();
  await expect(dialog).toContainText("更新はありません。");
  await expect(
    dialog.getByRole("button", { name: "取り込みを実行", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(inspect).toBeFocused();
});

test("確認後にJSONが変わったら再確認を求め、未確認の内容を更新しない", async ({
  page,
  metadataDirectory,
}) => {
  await openSettings(page, metadataDirectory);
  await page
    .getByRole("button", { name: "metadata を取り込む", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "メタデータの取り込み内容",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  writeMetadata(metadataDirectory, true, "Changed after preview");
  const confirm = dialog.getByRole("button", {
    name: "取り込みを実行",
    exact: true,
  });
  await confirm.click();
  await expect(dialog.getByRole("status")).toHaveText(
    messagesByLocale.ja.metadataImportChanged,
  );
  await expect(confirm).toBeDisabled();
  expect(storedTitle()).toEqual({ title: documentTestData.title });
  await dialog
    .getByRole("button", { name: "差分を再確認", exact: true })
    .click();
  await expect(confirm).toBeEnabled();
  await dialog.getByText(documentTestData.folderName, { exact: true }).click();
  await expect(
    dialog.getByRole("table", {
      name: `${documentTestData.folderName} 文書の項目`,
      exact: true,
    }),
  ).toContainText("Changed after preview");
  await confirm.click();
  await expect(dialog).not.toBeVisible();
  expect(storedTitle()).toEqual({ title: "Changed after preview" });
});

test("変更がない場合は取り込みを実行できない", async ({
  page,
  metadataDirectory,
}) => {
  writeMetadata(metadataDirectory, false);
  await openSettings(page, metadataDirectory);
  await page
    .getByRole("button", { name: "metadata を取り込む", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "メタデータの取り込み内容",
    exact: true,
  });
  await expect(dialog).toContainText("更新はありません。");
  await expect(
    dialog.getByRole("button", { name: "取り込みを実行", exact: true }),
  ).toBeDisabled();
  expect(storedTitle()).toEqual({ title: documentTestData.title });
});

test("差分確認と取り込みの通信失敗後も入力とモーダルを保って再試行できる", async ({
  page,
  metadataDirectory,
}) => {
  await openSettings(page, metadataDirectory);
  const inspect = page.getByRole("button", {
    name: "metadata を取り込む",
    exact: true,
  });
  await page.route(
    /\/admin\/settings\?\/previewMetadata$/,
    async (route) => {
      await route.abort("failed");
    },
    { times: 1 },
  );
  await inspect.click();
  await expect(page.getByRole("status")).toHaveText(
    messagesByLocale.ja.metadataPreviewFailed,
  );
  await expect(inspect).toBeEnabled();
  await expect(
    page.getByLabel("metadata URL / ディレクトリ", { exact: true }),
  ).toHaveValue(metadataDirectory);
  await inspect.click();
  const dialog = page.getByRole("dialog", {
    name: "メタデータの取り込み内容",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await page.route(
    /\/admin\/settings\?\/importMetadata$/,
    async (route) => {
      await route.abort("failed");
    },
    { times: 1 },
  );
  const confirm = dialog.getByRole("button", {
    name: "取り込みを実行",
    exact: true,
  });
  await confirm.click();
  await expect(dialog.getByRole("status")).toHaveText(
    messagesByLocale.ja.metadataImportFailed,
  );
  await expect(confirm).toBeEnabled();
  expect(storedTitle()).toEqual({ title: documentTestData.title });
  await confirm.click();
  await expect(dialog).not.toBeVisible();
  expect(storedTitle()).toEqual({ title: "Reviewed textbook" });
});
