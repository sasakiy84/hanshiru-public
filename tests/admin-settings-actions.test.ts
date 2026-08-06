// Exercises admin settings form actions through Request objects without starting an HTTP server.
import { isActionFailure } from "@sveltejs/kit";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { actions } from "../src/routes/admin/settings/+page.server";
import { createMigratedTestDatabase, type MigratedTestDatabase } from "./helpers/test-database";
import type { CurrentUser } from "../src/lib/types/domain";
import type { Locale } from "../src/lib/i18n/locales";

const admin: CurrentUser = { id: "admin-user", loginId: "admin", displayName: "Admin", role: "admin", locale: "ja" };

let database: MigratedTestDatabase;

beforeEach(() => {
  database = createMigratedTestDatabase("hanshiru-admin-settings-actions-");
  const now = new Date().toISOString();
  database.db.query(`INSERT INTO users (id, login_id, display_name, role, locale, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, 'ja', 'hash', ?, ?)`).run(admin.id, admin.loginId, admin.displayName, admin.role, now, now);
});

afterEach(() => {
  database.cleanup();
});

describe("admin settings form actions", () => {
  it("returns the resolved locale message when metadata import has no base URL", async () => {
    const jaResult = await runImportMetadataAction("ja");
    const enResult = await runImportMetadataAction("en");

    if (!isActionFailure(jaResult) || !isActionFailure(enResult)) throw new Error("metadata import did not fail validation");
    expect(jaResult.status).toBe(400);
    expect(jaResult.data).toMatchObject({ message: messagesByLocale.ja.metadataBaseUrlRequired });
    expect(enResult.status).toBe(400);
    expect(enResult.data).toMatchObject({ message: messagesByLocale.en.metadataBaseUrlRequired });
  });

  it("rejects VLM relation base URLs that can carry credentials or query secrets", async () => {
    const action = actions.save;
    if (action === undefined) throw new Error("save action is not defined");

    const userinfoResult = await action(buildSaveActionEvent({ vlm_relation_base_url: "https://token@example.test/v1" }));
    const queryResult = await action(buildSaveActionEvent({ vlm_relation_base_url: "https://example.test/v1?api_key=secret" }));
    const fragmentResult = await action(buildSaveActionEvent({ vlm_relation_base_url: "https://example.test/v1#secret" }));

    expect(isActionFailure(userinfoResult)).toBe(true);
    expect(isActionFailure(queryResult)).toBe(true);
    expect(isActionFailure(fragmentResult)).toBe(true);
  });

  it("saves VLM relation settings without storing an API key setting", async () => {
    const action = actions.save;
    if (action === undefined) throw new Error("save action is not defined");

    const result = await action(buildSaveActionEvent({ vlm_relation_base_url: "http://localhost:9379/v1" }));

    expect(result).toEqual({ ok: true });
    expect(database.db.query<{ value: string }, [string]>("SELECT value FROM app_settings WHERE key = ?").get("vlm_relation_base_url")?.value).toBe("http://localhost:9379/v1");
    expect(database.db.query<{ count: number }, []>("SELECT COUNT(*) AS count FROM app_settings WHERE key LIKE '%api_key%' OR key LIKE '%env%'").get()?.count).toBe(0);
  });
});

async function runImportMetadataAction(locale: Locale): Promise<unknown> {
  // settings の metadata import action を直接呼び、外部 API fetch は差し替えた関数で制御する。
  const action = actions.importMetadata;
  if (action === undefined) throw new Error("importMetadata action is not defined");
  return await action({
    request: new Request("http://example.test/admin/settings", { method: "POST" }),
    locals: { currentUser: admin, locale, messages: messagesByLocale[locale] },
    params: {}
  } as Parameters<typeof action>[0]);
}

function buildSaveActionEvent(overrides: Record<string, string> = {}): Parameters<NonNullable<typeof actions.save>>[0] {
  const form = new FormData();
  const values = {
    metadata_base_url: "",
    image_base_url: "",
    image_path_template: "{documentFolder}/{pageFileName}",
    annotation_import_base_url: "",
    vlm_relation_base_url: "",
    vlm_relation_model: "google/gemma-4-12B-it",
    vlm_relation_timeout_ms: "30000",
    vlm_relation_image_fetch_timeout_ms: "10000",
    vlm_relation_image_max_bytes: "10485760",
    ...overrides
  };
  for (const [key, value] of Object.entries(values)) form.set(key, value);
  return {
    request: new Request("http://example.test/admin/settings", { method: "POST", body: form }),
    locals: { currentUser: admin, locale: "ja", messages: messagesByLocale.ja },
    params: {}
  } as Parameters<NonNullable<typeof actions.save>>[0];
}
