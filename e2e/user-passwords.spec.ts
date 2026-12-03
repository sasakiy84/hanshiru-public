import { basePath } from "../src/lib/server/base-path.js";
import { getDatabase } from "../src/lib/server/db";
import { loginWithPassword, sessionCookieName } from "../src/lib/server/auth";
import { test as base, expect } from "./fixtures/playwright-test";
import { resetPlaywrightTestData } from "./fixtures/database-state";
import { authenticationUserTestData } from "./fixtures/authentication";
import type { Browser, BrowserContext, Page } from "@playwright/test";

// 発行したパスワードをfailure artifactへ残さない。
const test = base.extend<{ passwordIsolation: void }>({
  context: async ({ context }, use) => {
    // Playwrightのfailure時のARIA snapshotにも、発行した平文を残さない。
    const previous = process.env.PLAYWRIGHT_NO_COPY_PROMPT;
    process.env.PLAYWRIGHT_NO_COPY_PROMPT = "1";
    try {
      await use(context);
    } finally {
      try {
        await context.close();
      } finally {
        if (previous === undefined)
          delete process.env.PLAYWRIGHT_NO_COPY_PROMPT;
        else process.env.PLAYWRIGHT_NO_COPY_PROMPT = previous;
      }
    }
  },
  passwordIsolation: [
    async ({ databaseIsolation }, use) => {
      const db = getDatabase();
      const user = db
        .query<
          { password_hash: string; role: string; updated_at: string },
          [string]
        >("SELECT password_hash,role,updated_at FROM users WHERE id=?")
        .get(authenticationUserTestData.id);
      if (user === null) throw new Error("Authentication user not found");
      const sessions = db
        .query<
          {
            id: string;
            user_id: string;
            token_hash: string;
            expires_at: string;
            created_at: string;
          },
          [string]
        >("SELECT * FROM sessions WHERE user_id=?")
        .all(authenticationUserTestData.id);
      try {
        await use();
      } finally {
        await resetPlaywrightTestData(db);
        db.query(
          "DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE login_id LIKE 'password-e2e-%')",
        ).run();
        db.query(
          "DELETE FROM users WHERE login_id LIKE 'password-e2e-%'",
        ).run();
        db.query(
          "UPDATE users SET password_hash=?,role=?,updated_at=? WHERE id=?",
        ).run(
          user.password_hash,
          user.role,
          user.updated_at,
          authenticationUserTestData.id,
        );
        db.query("DELETE FROM sessions WHERE user_id=?").run(
          authenticationUserTestData.id,
        );
        for (const session of sessions)
          db.query(
            "INSERT INTO sessions(id,user_id,token_hash,expires_at,created_at) VALUES(?,?,?,?,?)",
          ).run(
            session.id,
            session.user_id,
            session.token_hash,
            session.expires_at,
            session.created_at,
          );
      }
    },
    { auto: true },
  ],
});
test.use({ screenshot: "off", trace: "off", video: "off" });

async function openPage(page: Page, path: string): Promise<void> {
  const navigation = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/activity/navigation"),
  );
  await page.goto(`${basePath}${path}`);
  expect((await navigation).status()).toBe(204);
}
function storedHash(): string {
  const row = getDatabase()
    .query<
      { password_hash: string },
      [string]
    >("SELECT password_hash FROM users WHERE id=?")
    .get(authenticationUserTestData.id);
  if (row === null) throw new Error("Authentication user not found");
  return row.password_hash;
}
async function sessionContext(
  browser: Browser,
  origin: string,
  token: string,
): Promise<BrowserContext> {
  const context = await browser.newContext({
    baseURL: origin,
    storageState: { cookies: [], origins: [] },
  });
  await context.addCookies([
    {
      name: sessionCookieName,
      value: token,
      domain: new URL(origin).hostname,
      path: basePath || "/",
      httpOnly: true,
      sameSite: "Lax",
      secure: false,
    },
  ]);
  return context;
}

test("本人がパスワードを再生成し、操作中のログインを保って他の端末を失効できる", async ({
  page,
  browser,
}, testInfo) => {
  const origin = testInfo.project.use.baseURL;
  const previousPassword = process.env.PLAYWRIGHT_E2E_PASSWORD;
  if (typeof origin !== "string" || previousPassword === undefined)
    throw new Error("E2E configuration missing");
  const peerLogin = await loginWithPassword(
    authenticationUserTestData.loginId,
    previousPassword,
  );
  if (peerLogin === null) throw new Error("Could not create peer session");
  const peer = await sessionContext(browser, origin, peerLogin.token);
  try {
    await openPage(page, "/tasks");
    const navigation = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith("/api/activity/navigation"),
    );
    await page
      .getByRole("link", {
        name: `アカウント: ${authenticationUserTestData.displayName}`,
        exact: true,
      })
      .click();
    expect((await navigation).status()).toBe(204);
    const before = storedHash();
    await page
      .getByRole("button", { name: "パスワードを再生成", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("button", { name: "キャンセル", exact: true }),
    ).toBeFocused();
    await dialog
      .getByRole("button", { name: "キャンセル", exact: true })
      .click();
    expect(storedHash() === before).toBe(true);

    await page
      .getByRole("button", { name: "パスワードを再生成", exact: true })
      .click();
    let release: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/users/*/password", async (route) => {
      await held;
      await route.continue();
    });
    const request = page.waitForRequest((request) =>
      new URL(request.url()).pathname.endsWith("/password"),
    );
    const response = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith("/password"),
    );
    try {
      await dialog
        .getByRole("button", { name: "パスワードを再生成", exact: true })
        .click();
      await request;
      await expect(
        dialog.getByRole("button", { name: "発行中…", exact: true }),
      ).toBeDisabled();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeVisible();
    } finally {
      release?.();
      await response;
    }
    await page.unroute("**/api/users/*/password");
    const password = await dialog
      .getByLabel("新しいパスワード", { exact: true })
      .inputValue();
    expect(/^[A-Za-z0-9_-]{24}$/.test(password)).toBe(true);
    expect((await response).headers()["cache-control"]).toBe("no-store");
    await dialog.getByRole("button", { name: "閉じる", exact: true }).click();
    await expect(
      page.getByLabel("新しいパスワード", { exact: true }),
    ).toHaveCount(0);
    const refreshed = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith("/api/activity/navigation"),
    );
    await page.reload();
    await refreshed;
    await expect(
      page.getByRole("heading", { name: "アカウント", exact: true }),
    ).toBeVisible();
    expect(
      (
        await peer.request.get(`${basePath}/tasks`, { maxRedirects: 0 })
      ).status(),
    ).toBe(303);
    expect(
      (await loginWithPassword(
        authenticationUserTestData.loginId,
        previousPassword,
      )) === null,
    ).toBe(true);

    // 入力値をテスト操作のログへ含めず、新しいパスワードでログインする。
    const loginPage = await peer.newPage();
    await loginPage.goto(`${basePath}/login`);
    await loginPage.getByLabel("パスワード", { exact: true }).waitFor();
    const signedInNavigation = loginPage.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith("/api/activity/navigation"),
    );
    await loginPage.evaluate(
      ({ loginId, password }) => {
        const login = document.querySelector('input[name="loginId"]');
        const secret = document.querySelector('input[name="password"]');
        if (
          !(login instanceof HTMLInputElement) ||
          !(secret instanceof HTMLInputElement) ||
          secret.form === null
        )
          throw new Error("Login form missing");
        login.value = loginId;
        secret.value = password;
        secret.form.requestSubmit();
      },
      { loginId: authenticationUserTestData.loginId, password },
    );
    await expect(loginPage).toHaveURL(new RegExp(`${basePath}/tasks$`));
    expect((await signedInNavigation).status()).toBe(204);
  } finally {
    await peer.close();
  }
});

test("管理者が新規ユーザーのパスワードを発行し、既存ユーザーにも再発行できる", async ({
  page,
  context,
  browser,
}, testInfo) => {
  getDatabase()
    .query("UPDATE users SET role='admin' WHERE id=?")
    .run(authenticationUserTestData.id);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openPage(page, "/admin/users");
  const loginId = "password-e2e-created";
  await page.getByLabel("ログイン ID", { exact: true }).fill(loginId);
  await page.getByLabel("表示名", { exact: true }).fill("Password user");
  const created = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/admin/users"),
  );
  await page.getByRole("button", { name: "作成", exact: true }).click();
  expect((await created).status()).toBe(201);
  expect((await created).headers()["cache-control"]).toBe("no-store");
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByLabel("新しいパスワード", { exact: true }),
  ).toBeVisible();
  const password = await dialog
    .getByLabel("新しいパスワード", { exact: true })
    .inputValue();
  await dialog.getByRole("button", { name: "コピー", exact: true }).click();
  await expect(dialog.getByRole("status")).toHaveText("コピーしました。");
  expect(
    await page.evaluate(
      async (expected) => (await navigator.clipboard.readText()) === expected,
      password,
    ),
  ).toBe(true);
  await dialog.getByRole("button", { name: "閉じる", exact: true }).click();
  const targetLogin = await loginWithPassword(loginId, password);
  if (targetLogin === null) throw new Error("New user's login failed");
  const origin = testInfo.project.use.baseURL;
  if (typeof origin !== "string") throw new Error("E2E origin missing");
  const targetContext = await sessionContext(
    browser,
    origin,
    targetLogin.token,
  );
  try {
    await page
      .getByRole("button", { name: `${loginId} パスワードを発行`, exact: true })
      .click();
    await expect(dialog).toContainText("すべての端末はログアウトします。");
    await dialog
      .getByRole("button", { name: "パスワードを再生成", exact: true })
      .click();
    await expect(
      dialog.getByLabel("新しいパスワード", { exact: true }),
    ).toBeVisible();
    const replacement = await dialog
      .getByLabel("新しいパスワード", { exact: true })
      .inputValue();
    expect(replacement !== password).toBe(true);
    expect(
      (
        await targetContext.request.get(`${basePath}/tasks`, {
          maxRedirects: 0,
        })
      ).status(),
    ).toBe(303);
    expect((await loginWithPassword(loginId, password)) === null).toBe(true);
    expect((await loginWithPassword(loginId, replacement)) !== null).toBe(true);
    await dialog.getByRole("button", { name: "閉じる", exact: true }).click();
    await expect(
      page.getByLabel("新しいパスワード", { exact: true }),
    ).toHaveCount(0);
  } finally {
    await targetContext.close();
  }
});

test("本人以外への発行を拒否し、通信に失敗した再生成を再試行できる", async ({
  page,
}, testInfo) => {
  const origin = testInfo.project.use.baseURL;
  if (typeof origin !== "string") throw new Error("E2E origin missing");
  await openPage(page, "/account");
  const before = storedHash();
  expect(
    (
      await page.request.post(`${basePath}/api/users/other-user/password`, {
        headers: { origin },
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await page.request.post(`${basePath}/api/admin/users`, {
        headers: { origin },
        data: { loginId: "not-allowed", displayName: "Denied", role: "admin" },
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await page.request.post(
        `${basePath}/api/users/${authenticationUserTestData.id}/password`,
        { headers: { origin: "https://unrelated.invalid" } },
      )
    ).status(),
  ).toBe(403);
  expect(storedHash() === before).toBe(true);
  await page
    .getByRole("button", { name: "パスワードを再生成", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await page.route("**/api/users/*/password", (route) => route.abort("failed"));
  await dialog
    .getByRole("button", { name: "パスワードを再生成", exact: true })
    .click();
  await expect(dialog.getByRole("status")).toHaveText(
    "パスワードの発行を確認できませんでした。",
  );
  await expect(
    dialog.getByRole("button", { name: "パスワードを再生成", exact: true }),
  ).toBeEnabled();
  expect(storedHash() === before).toBe(true);
  await page.unroute("**/api/users/*/password");
  await dialog
    .getByRole("button", { name: "パスワードを再生成", exact: true })
    .click();
  await expect(
    dialog.getByLabel("新しいパスワード", { exact: true }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "閉じる", exact: true }).click();
});

test("新規登録の入力を保持し、重複や通信失敗後に再試行できる", async ({
  page,
}) => {
  getDatabase()
    .query("UPDATE users SET role='admin' WHERE id=?")
    .run(authenticationUserTestData.id);
  await openPage(page, "/admin/users");
  const login = page.getByLabel("ログイン ID", { exact: true });
  const name = page.getByLabel("表示名", { exact: true });
  await login.fill(authenticationUserTestData.loginId);
  await name.fill("Retry user");
  await page.getByRole("button", { name: "作成", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText(
    "このログイン ID は登録済みです。",
  );
  await expect(name).toHaveValue("Retry user");
  await login.fill("password-e2e-retry");
  await page.route("**/api/admin/users", (route) => route.abort("failed"));
  await page.getByRole("button", { name: "作成", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText(
    "パスワードの発行を確認できませんでした。",
  );
  await expect(login).toHaveValue("password-e2e-retry");
  await page.unroute("**/api/admin/users");
  await page.getByRole("button", { name: "作成", exact: true }).click();
  await expect(
    page.getByRole("dialog").getByLabel("新しいパスワード", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("row").filter({ hasText: "password-e2e-retry" }),
  ).toBeVisible();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "閉じる", exact: true })
    .click();
});
