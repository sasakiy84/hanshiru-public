import { basePath } from "../src/lib/server/base-path.js";
import { getDatabase } from "../src/lib/server/db";
import {
  upsertDocumentRow,
  upsertDocumentPageRows,
} from "../src/lib/server/repositories/document-sql";
import type { DocumentRecord } from "../src/lib/types/domain";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures/playwright-test";
import { authenticationUserTestData } from "./fixtures/authentication";

const documents: DocumentRecord[] = [
  {
    id: "search-alpha",
    title: "高校 英語 Alpha",
    folderName: "東書_English_I",
    creator: "佐々木",
    repository: "",
    collectionName: "",
    documentType: "",
    thumbnailFileName: "1.png",
    pageCount: 3,
  },
  {
    id: "search-beta",
    title: "高校 英語 Beta",
    folderName: "東書_English_II",
    creator: "田中",
    repository: "",
    collectionName: "",
    documentType: "",
    thumbnailFileName: "1.png",
    pageCount: 2,
  },
  {
    id: "search-math",
    title: "中学 数学 Alpha",
    folderName: "math",
    creator: "佐々木",
    repository: "",
    collectionName: "",
    documentType: "",
    thumbnailFileName: "1.png",
    pageCount: 1,
  },
];

test.beforeEach(() => {
  const db = getDatabase();
  db.query("UPDATE users SET role='admin' WHERE id=?").run(
    authenticationUserTestData.id,
  );
  for (const document of documents) {
    upsertDocumentRow(db, document);
    upsertDocumentPageRows(
      db,
      Array.from({ length: document.pageCount }, (_, index) => ({
        id: `${document.id}-${index}`,
        documentId: document.id,
        fileName: `${index + 1}.png`,
        pageOrder: index + 1,
      })),
    );
  }
});
test.afterEach(() => {
  getDatabase()
    .query("UPDATE users SET role='annotator' WHERE id=?")
    .run(authenticationUserTestData.id);
});

async function openAdminTasks(page: Page): Promise<void> {
  const navigation = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/activity/navigation"),
  );
  await page.goto(`${basePath}/admin/tasks`);
  expect((await navigation).status()).toBe(204);
}

test("文書をAND検索して選ぶと終了ページが最大になり、その範囲で登録できる", async ({
  page,
}) => {
  await openAdminTasks(page);
  const search = page
    .getByRole("combobox", { name: "文書一覧", exact: true })
    .and(page.locator("input"));
  const create = page.getByRole("button", { name: "作成", exact: true });
  await expect(create).toBeDisabled();
  await expect(page.getByLabel("終了ページ", { exact: true })).toBeDisabled();

  // 題名とフォルダ名をまたぐAND検索で候補を選び、手入力した範囲を文書変更時にリセットする。
  await search.fill("高校　ａｌｐｈａ 東書");
  const suggestions = page.getByRole("listbox", {
    name: "文書一覧",
    exact: true,
  });
  await expect(suggestions.getByRole("option")).toHaveCount(1);
  await expect(suggestions).toContainText("東書_English_I");
  await suggestions.getByRole("option", { name: /高校 英語 Alpha/ }).click();
  await expect(search).toBeFocused();
  await expect(search).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByLabel("開始ページ", { exact: true })).toHaveValue("1");
  await expect(page.getByLabel("終了ページ", { exact: true })).toHaveValue("3");
  await expect(page.getByLabel("終了ページ", { exact: true })).toHaveAttribute(
    "max",
    "3",
  );
  await page.getByLabel("開始ページ", { exact: true }).fill("2");
  await page.getByLabel("終了ページ", { exact: true }).fill("2");
  await search.fill("Beta 高校");
  await expect(create).toBeDisabled();
  await suggestions.getByRole("option", { name: /高校 英語 Beta/ }).click();
  await expect(page.getByLabel("開始ページ", { exact: true })).toHaveValue("1");
  await expect(page.getByLabel("終了ページ", { exact: true })).toHaveValue("2");
  await expect(page.getByLabel("終了ページ", { exact: true })).toHaveAttribute(
    "max",
    "2",
  );

  await page.getByLabel("メモ", { exact: true }).fill("search registration");
  const navigation = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/activity/navigation"),
  );
  await create.click();
  expect((await navigation).status()).toBe(204);
  await expect
    .poll(() =>
      getDatabase()
        .query<
          { document_id: string; pages: number },
          []
        >("SELECT annotation_tasks.document_id, COUNT(annotation_task_pages.id) AS pages FROM annotation_tasks JOIN annotation_task_pages ON annotation_task_pages.task_id=annotation_tasks.id WHERE note='search registration' GROUP BY annotation_tasks.id")
        .get(),
    )
    .toEqual({ document_id: "search-beta", pages: 2 });
});

test("候補を矢印とEnterで選択でき、EscapeとTabで閉じられる", async ({
  page,
}) => {
  await openAdminTasks(page);
  const search = page
    .getByRole("combobox", { name: "文書一覧", exact: true })
    .and(page.locator("input"));
  const suggestions = page.getByRole("listbox", {
    name: "文書一覧",
    exact: true,
  });
  await search.fill("高校 英語");
  await expect(suggestions.getByRole("option")).toHaveCount(2);
  await search.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  await expect(search).toHaveAttribute("aria-expanded", "true");
  await expect(
    page.getByRole("button", { name: "作成", exact: true }),
  ).toBeDisabled();
  await search.press("ArrowDown");
  await expect(
    suggestions.getByRole("option", { selected: true }),
  ).toContainText("Alpha");
  await search.press("ArrowDown");
  await expect(
    suggestions.getByRole("option", { selected: true }),
  ).toContainText("Beta");
  await search.press("ArrowUp");
  await expect(
    suggestions.getByRole("option", { selected: true }),
  ).toContainText("Alpha");
  await search.press("Escape");
  await expect(suggestions).not.toBeVisible();
  await expect(search).toHaveValue("高校 英語");
  await search.press("ArrowDown");
  await search.press("Enter");
  await expect(search).toHaveValue("高校 英語 Alpha");
  await expect(search).toBeFocused();
  await expect(page.getByLabel("終了ページ", { exact: true })).toHaveValue("3");
  await search.click();
  await expect(suggestions).toBeVisible();
  await search.press("Tab");
  await expect(suggestions).not.toBeVisible();
  await expect(
    page
      .locator('form[action="?/create"]')
      .getByRole("combobox", { name: "担当者", exact: true }),
  ).toBeFocused();
});

test("候補がない検索と選択後の入力変更では誤った文書を登録しない", async ({
  page,
}) => {
  await openAdminTasks(page);
  const search = page
    .getByRole("combobox", { name: "文書一覧", exact: true })
    .and(page.locator("input"));
  const create = page.getByRole("button", { name: "作成", exact: true });
  await search.fill("佐々木 高校");
  await search.press("Enter");
  await expect(create).toBeEnabled();
  await search.fill("高校 数学");
  await expect(
    page.getByText("一致する文書がありません。", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByRole("listbox").getByRole("option")).toHaveCount(0);
  await expect(create).toBeDisabled();
  await expect(page.getByLabel("終了ページ", { exact: true })).toBeDisabled();
  await search.press("ArrowUp");
  await search.press("Enter");
  await expect(search).not.toHaveAttribute("aria-activedescendant");
  await expect(
    page.locator('form[action="?/create"] input[name="documentId"]'),
  ).toHaveValue("");
  await page.getByRole("heading", { name: "タスク一覧", exact: true }).click();
  await expect(page.getByRole("listbox")).not.toBeVisible();
  expect(
    getDatabase()
      .query<
        { count: number },
        []
      >("SELECT COUNT(*) AS count FROM annotation_tasks")
      .get()?.count,
  ).toBe(1);
});

test("候補をスクロールしていても検索語を変えたら先頭から表示する", async ({
  page,
}) => {
  const db = getDatabase();
  for (let index = 1; index <= 25; index += 1) {
    upsertDocumentRow(db, {
      ...documents[0],
      id: `reference-${index}`,
      folderName: `reference-${index}`,
      title: `参考資料 ${String(index).padStart(2, "0")}`,
    });
  }
  await openAdminTasks(page);
  const search = page
    .getByRole("combobox", { name: "文書一覧", exact: true })
    .and(page.locator("input"));
  const suggestions = page.getByRole("listbox", {
    name: "文書一覧",
    exact: true,
  });
  await search.click();
  await expect(suggestions.getByRole("option")).toHaveCount(20);
  await search.press("ArrowUp");
  await expect(
    suggestions.getByRole("option", { selected: true }),
  ).toBeInViewport();
  await search.fill("参考資料");
  await expect(
    page.getByText("20 / 25 件の候補", { exact: true }),
  ).toBeVisible();
  await expect(
    suggestions.getByRole("option", { name: /参考資料 01/ }),
  ).toBeInViewport();
});
