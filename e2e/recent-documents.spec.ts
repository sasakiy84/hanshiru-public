import { basePath } from "../src/lib/server/base-path.js";
import { getDatabase } from "../src/lib/server/db";
import { upsertDocumentRow } from "../src/lib/server/repositories/document-sql";
import { recentDocumentsStorageKey } from "../src/lib/recent-documents";
import type { DocumentRecord } from "../src/lib/types/domain";
import { test, expect } from "./fixtures/playwright-test";
import { documentTestData } from "./fixtures/document";

const documents: DocumentRecord[] = Array.from({ length: 10 }, (_, index) => ({
  id: `recent-${index + 1}`,
  title: `最近の教科書 ${index + 1}${index === 9 ? " とても長い文書名を省略して表示するための教科書" : ""}`,
  folderName: `最近の文書 ${String(index + 1).padStart(2, "0")}`,
  creator: index === 0 || index === 9 ? "佐々木" : "田中",
  repository: "",
  collectionName: "",
  documentType: "image",
  thumbnailFileName: "",
  pageCount: 0,
}));

test.beforeEach(() => {
  for (const document of documents) upsertDocumentRow(getDatabase(), document);
});

test("狭い画面でも長い文書名の履歴カードが画面内に収まる", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(
    ({ key, folders }) => localStorage.setItem(key, JSON.stringify(folders)),
    { key: recentDocumentsStorageKey, folders: documents.slice(2).reverse().map((document) => document.folderName) },
  );
  await page.goto(`${basePath}/`);
  const recent = page.getByRole("region", { name: "最近見た文書", exact: true });
  await expect(recent.getByRole("link")).toHaveCount(8);
  const newest = recent.getByRole("link").filter({ hasText: documents[9].title });
  await expect(newest).toBeInViewport({ ratio: 1 });
  await newest.click();
  await expect(page.getByRole("heading", { name: documents[9].title, exact: true })).toBeVisible();
});

test("最近見た文書を新しい順で8件表示し、再訪・検索・再読み込みでも重複させない", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${basePath}/`);
  const recent = page.getByRole("region", {
    name: "最近見た文書",
    exact: true,
  });
  await expect(recent).toHaveCount(0);
  // 既存の履歴を用意し、新規閲覧と再訪だけを実際の画面から操作する。
  const history = documents.slice(1, 9);
  await page.evaluate(
    ({ key, folders }) => localStorage.setItem(key, JSON.stringify(folders)),
    { key: recentDocumentsStorageKey, folders: history.map((document) => document.folderName) },
  );
  await page.reload();
  await page.getByRole("link").filter({ has: page.getByText(documents[9].title, { exact: true }) }).click();
  await expect(page.getByRole("heading", { name: documents[9].title, exact: true })).toBeVisible();
  await page.getByRole("navigation", { name: "Primary navigation" }).getByRole("link", { name: "文書", exact: true }).click();
  const expected = [documents[9], ...history.slice(0, 7)];
  await expect(recent.getByRole("link")).toHaveCount(8);
  await expect(recent.locator("strong")).toHaveText(
    expected.map((document) => document.title),
  );
  const remaining = page.getByRole("region", {
    name: "その他の文書",
    exact: true,
  });
  await expect(remaining.getByRole("link")).toHaveCount(3);

  // 再訪は先頭へ移動するだけで、同じ文書を追加しない。
  const revisited = expected[3];
  await recent.getByRole("link").filter({ hasText: revisited.title }).click();
  await expect
    .poll(() =>
      page.evaluate(
        (key) => JSON.parse(localStorage.getItem(key) ?? "[]"),
        recentDocumentsStorageKey,
      ),
    )
    .toEqual(
      [
        revisited,
        ...expected.filter((document) => document.id !== revisited.id),
      ].map((document) => document.folderName),
    );
  await page
    .getByRole("navigation", { name: "Primary navigation" })
    .getByRole("link", { name: "文書", exact: true })
    .click();
  await expect(page).toHaveURL((url) => url.pathname === `${basePath}/`);
  await page.reload();
  await expect(recent.locator("strong")).toHaveText(
    [
      revisited,
      ...expected.filter((document) => document.id !== revisited.id),
    ].map((document) => document.title),
  );

  // 履歴から外れた文書も、通常のAND検索で探せる。
  const search = page.getByRole("searchbox", { name: "検索", exact: true });
  await search.fill("佐々木 01");
  await expect(recent).toHaveCount(0);
  const matches = page.getByRole("region", { name: "文書一覧", exact: true });
  await expect(matches.getByRole("link")).toHaveCount(1);
  await expect(matches).toContainText(documents[0].title);
  await search.fill("");
  await expect(recent.getByRole("link")).toHaveCount(8);
});

test("壊れた履歴を無視し、別タブの文書・注釈画面の閲覧を反映する", async ({
  page,
  context,
}) => {
  await page.goto(`${basePath}/`);
  await page.evaluate(
    (key) => localStorage.setItem(key, "invalid JSON"),
    recentDocumentsStorageKey,
  );
  await page.reload();
  const recent = page.getByRole("region", {
    name: "最近見た文書",
    exact: true,
  });
  await expect(recent).toHaveCount(0);
  await expect(
    page
      .getByRole("region", { name: "文書一覧", exact: true })
      .getByRole("link"),
  ).toHaveCount(11);

  const taskPage = getDatabase()
    .query<
      { task_id: string; id: string },
      []
    >("SELECT task_id, id FROM annotation_task_pages ORDER BY task_page_order LIMIT 1")
    .get();
  if (taskPage === null) throw new Error("Annotation fixture is missing.");
  const otherTab = await context.newPage();
  await otherTab.goto(
    `${basePath}/annotate/${taskPage.task_id}/${taskPage.id}`,
  );
  await expect(
    otherTab.getByRole("img").and(otherTab.locator("[aria-busy]")),
  ).toHaveAttribute("aria-busy", "false");
  await expect(recent.getByRole("link")).toHaveCount(1);
  await expect(recent).toContainText(documentTestData.title);

  await otherTab.goto(
    `${basePath}/documents/${encodeURIComponent(documents[0].folderName)}`,
  );
  await expect(recent.locator("strong")).toHaveText([
    documents[0].title,
    documentTestData.title,
  ]);
  await otherTab.close();

  // 登録から消えた文書は、履歴にフォルダ名が残っていても表示しない。
  getDatabase().query("DELETE FROM documents WHERE id=?").run(documents[0].id);
  await page.reload();
  await expect(recent.locator("strong")).toHaveText([documentTestData.title]);
});
