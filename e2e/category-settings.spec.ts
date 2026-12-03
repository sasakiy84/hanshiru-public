import { basePath } from "../src/lib/server/base-path.js";
import { test as base, expect } from "./fixtures/playwright-test";
import { getDatabase } from "../src/lib/server/db";
import { createCategoryAlias } from "../src/lib/server/repositories/categories";
import { retrieveCategorySettings } from "../src/lib/server/repositories/category-settings";
import { authenticationUserTestData } from "./fixtures/authentication";
import { categoryAliasTestData } from "./fixtures/category-aliases";
import type { CurrentUser } from "../src/lib/types/domain";

const test = base.extend<{ adminRole: void }>({
  adminRole: [
    async ({ databaseIsolation }, use) => {
      const db = getDatabase();
      const previous = db
        .query<
          { role: string },
          [string]
        >("SELECT role FROM users WHERE id = ?")
        .get(authenticationUserTestData.id);
      if (previous === null) throw new Error("Authentication user not found");
      db.query("UPDATE users SET role = 'admin' WHERE id = ?").run(
        authenticationUserTestData.id,
      );
      try {
        await use();
      } finally {
        db.query("UPDATE users SET role = ? WHERE id = ?").run(
          previous.role,
          authenticationUserTestData.id,
        );
      }
    },
    { auto: true },
  ],
});

test("カテゴリと別名を矢印で並べ替え、編集内容と一括保存しても注釈を保持する", async ({
  page,
}) => {
  const db = getDatabase();
  const admin: CurrentUser = { ...authenticationUserTestData, role: "admin" };
  createCategoryAlias(
    {
      name: "Second alias",
      descriptionMarkdown: "",
      categoryIds: ["cat-title"],
    },
    admin,
    db,
  );
  const before = retrieveCategorySettings(db);
  const nodes = db
    .query(
      "SELECT * FROM annotation_nodes ORDER BY annotation_task_page_id, node_type, node_id",
    )
    .all();
  const assignments = db
    .query(
      "SELECT * FROM annotation_box_categories ORDER BY annotation_task_page_id, node_id, member_order",
    )
    .all();
  await page.goto(`${basePath}/admin/categories`);
  const categories = page.getByRole("table", { name: "カテゴリ", exact: true });
  const aliases = page.getByRole("table", { name: "エイリアス", exact: true });
  const save = page.getByRole("button", { name: "保存", exact: true });
  await expect(save).toHaveCount(1);
  await expect(save).toBeDisabled();
  await expect(page.getByRole("spinbutton")).toHaveCount(0);
  await expect(
    categories.getByRole("button", {
      name: "illustration 上へ移動",
      exact: true,
    }),
  ).toBeDisabled();
  await expect(
    categories.getByRole("button", { name: "未分類 下へ移動", exact: true }),
  ).toBeDisabled();
  await categories
    .getByRole("textbox", { name: "illustration 説明", exact: true })
    .fill("Edited category description");
  const moveDown = categories.getByRole("button", {
    name: "illustration 下へ移動",
    exact: true,
  });
  await moveDown.click();
  await expect(moveDown).toBeFocused();
  await expect(
    categories
      .getByRole("textbox", { name: "カテゴリ名", exact: true })
      .first(),
  ).toHaveValue("photo");
  await aliases
    .getByRole("textbox", {
      name: `${categoryAliasTestData.name} 説明`,
      exact: true,
    })
    .fill("Edited alias description");
  await aliases
    .getByRole("button", {
      name: `${categoryAliasTestData.name} 下へ移動`,
      exact: true,
    })
    .click();
  expect(retrieveCategorySettings(db)).toEqual(before);
  await expect(
    categories
      .getByRole("textbox", { name: "カテゴリ名", exact: true })
      .first(),
  ).toHaveValue("photo");
  await save.click();
  await expect(page.getByRole("status")).toHaveText("保存しました。");
  await expect(save).toBeDisabled();
  const saved = retrieveCategorySettings(db);
  expect(saved.categories.map((category) => category.id)).toEqual([
    before.categories[1].id,
    before.categories[0].id,
    ...before.categories.slice(2).map((category) => category.id),
  ]);
  expect(saved.categories.map((category) => category.sortOrder)).toEqual(
    saved.categories.map((_, index) => index),
  );
  expect(
    saved.categories.find((category) => category.id === "cat-illustration")
      ?.descriptionMarkdown,
  ).toBe("Edited category description");
  expect(saved.aliases.map((alias) => alias.id)).toEqual(
    before.aliases.map((alias) => alias.id).reverse(),
  );
  expect(
    saved.aliases.find((alias) => alias.id === categoryAliasTestData.id),
  ).toMatchObject({
    descriptionMarkdown: "Edited alias description",
    categoryIds: before.aliases[0].categoryIds,
  });
  expect(
    db
      .query(
        "SELECT * FROM annotation_nodes ORDER BY annotation_task_page_id, node_type, node_id",
      )
      .all(),
  ).toEqual(nodes);
  expect(
    db
      .query(
        "SELECT * FROM annotation_box_categories ORDER BY annotation_task_page_id, node_id, member_order",
      )
      .all(),
  ).toEqual(assignments);
  await page.reload();
  await expect(save).toBeDisabled();
  await expect(
    categories
      .getByRole("textbox", { name: "カテゴリ名", exact: true })
      .first(),
  ).toHaveValue("photo");
  await expect(
    aliases.getByRole("textbox", { name: "エイリアス名", exact: true }).first(),
  ).toHaveValue("Second alias");
});

test("一括保存の通信失敗後も編集を保持して再試行でき、競合時には上書きしない", async ({
  page,
}) => {
  const db = getDatabase();
  await page.goto(`${basePath}/admin/categories`);
  const description = page
    .getByRole("table", { name: "カテゴリ", exact: true })
    .getByRole("textbox", { name: "title 説明", exact: true });
  const save = page.getByRole("button", { name: "保存", exact: true });
  const status = page.getByRole("status");
  const actionUrl = /\/admin\/categories\?\/save$/;
  await description.fill("Keep this draft");
  await page.route(actionUrl, (route) => route.abort());
  await save.click();
  await expect(status).toHaveText("保存に失敗しました。");
  await expect(description).toHaveValue("Keep this draft");
  await expect(save).toBeEnabled();
  await page.unroute(actionUrl);
  await save.click();
  await expect(status).toHaveText("保存しました。");
  await expect(save).toBeDisabled();
  expect(
    retrieveCategorySettings(db).categories.find(
      (category) => category.id === "cat-title",
    )?.descriptionMarkdown,
  ).toBe("Keep this draft");
  await description.fill("Stale draft");
  db.query(
    "UPDATE annotation_categories SET description_markdown = 'Changed elsewhere' WHERE id = 'cat-title'",
  ).run();
  const responsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).search === "?/save",
  );
  await save.click();
  expect(await (await responsePromise).json()).toMatchObject({
    type: "failure",
    status: 409,
  });
  await expect(status).toContainText(
    "カテゴリ設定が別の操作で更新されました。",
  );
  await expect(description).toHaveValue("Stale draft");
  expect(
    retrieveCategorySettings(db).categories.find(
      (category) => category.id === "cat-title",
    )?.descriptionMarkdown,
  ).toBe("Changed elsewhere");
});
