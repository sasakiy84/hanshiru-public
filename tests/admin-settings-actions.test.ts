// Exercises admin settings form actions through Request objects without starting an HTTP server.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { upsertSetting, retrieveSetting } from "../src/lib/server/repositories";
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
  it("stores a direct image root and rejects unavailable roots before saving", async () => {
    const action = actions.save;
    if (action === undefined) throw new Error("save action is not defined");
    expect(await action(buildSaveActionEvent({ image_root_directory: database.directory }))).toEqual({ ok: true });
    expect(database.db.query("SELECT value FROM app_settings WHERE key = 'image_root_directory'").get()).toEqual({ value: database.directory });
    const invalid = await action(buildSaveActionEvent({ image_root_directory: join(database.directory, "missing") }));
    expect(invalid).toMatchObject({ status: 400, data: { message: messagesByLocale.ja.invalidImageRootDirectory } });
    expect(database.db.query("SELECT value FROM app_settings WHERE key = 'image_root_directory'").get()).toEqual({ value: database.directory });
  });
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
  const action = actions.previewMetadata;
  if (action === undefined) throw new Error("importMetadata action is not defined");
  return await action({
    request: new Request("http://example.test/admin/settings?/previewMetadata", { method: "POST", body: new URLSearchParams({ metadata_base_url: retrieveSetting("metadata_base_url", "") }) }),
    locals: { currentUser: admin, locale, messages: messagesByLocale[locale] },
    params: {}
  } as Parameters<typeof action>[0]);
}

function buildSaveActionEvent(overrides: Record<string, string> = {}): Parameters<NonNullable<typeof actions.save>>[0] {
  const form = new FormData();
  const values = {
    metadata_base_url: "",
    image_base_url: "/media/documents",
    image_path_template: "{documentFolder}/{pageFileName}",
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

describe("explicit image base URL", () => {
  it.each(["", "/datasets/images", "/datasets/images/"])("rejects the obsolete image setting %s", async (value) => {
    const result = await actions.save!(buildSaveActionEvent({ image_base_url: value }));
    expect(isActionFailure(result)).toBe(true);
    if (!isActionFailure(result)) throw new Error("Image base URL was accepted");
    expect(result.status).toBe(400);
    expect(result.data).toMatchObject({ message: messagesByLocale.ja.invalidImageBaseUrl });
  });
});

describe("shared VLM limits", () => {
  it.each([
    ["vlm_relation_timeout_ms", "0"],
    ["vlm_relation_timeout_ms", "120001"],
    ["vlm_relation_image_fetch_timeout_ms", "1.5"],
    ["vlm_relation_image_fetch_timeout_ms", "120001"],
    ["vlm_relation_image_max_bytes", "-1"],
    ["vlm_relation_image_max_bytes", "52428801"],
  ])("rejects %s=%s without saving settings", async (key, value) => {
    const result = await actions.save!(buildSaveActionEvent({ [key]: value }));
    if (!isActionFailure(result)) throw new Error("Invalid VLM limit was accepted");
    expect(result.status).toBe(400);
    expect(result.data).toEqual({ message: messagesByLocale.ja.invalidVlmRelationLimit });
    expect(database.db.query("SELECT key FROM app_settings").all()).toEqual([]);
  });
});


describe("metadata import errors", () => {
  it.each<[string, string | null, "metadataImportInvalidJson" | "metadataImportInvalidFormat", string]>([
    ["{broken", null, "metadataImportInvalidJson", "metadata/all-documents.json"],
    ['{"documents":[{"folder_name":"book"}]}', null, "metadataImportInvalidFormat", "metadata/all-documents.json"],
    ['{"documents":[{"folderName":"book"}]}', "{broken", "metadataImportInvalidJson", "metadata/book/metadata.json"],
    ['{"documents":[{"folderName":"book"}]}', '{"pages":[{}]}', "metadataImportInvalidFormat", "metadata/book/metadata.json"],
  ])("returns a form failure for invalid metadata %#", async (list, page, key, fileName) => {
    const metadata = join(database.directory, "metadata");
    mkdirSync(join(metadata, "book"), { recursive: true });
    writeFileSync(join(metadata, "all-documents.json"), list);
    if (page !== null) writeFileSync(join(metadata, "book", "metadata.json"), page);
    upsertSetting("metadata_base_url", database.directory, admin);
    for (const locale of ["ja", "en"] as const) {
      const result = await runImportMetadataAction(locale);
      if (!isActionFailure(result)) throw new Error("Metadata error was not handled");
      expect(result.status).toBe(400);
      expect(result.data).toEqual({ message: messagesByLocale[locale][key].replace("{file}", fileName) });
    }
    expect(database.db.query("SELECT id FROM documents").all()).toEqual([]);
  });

  it("reports a missing metadata file as unavailable", async () => {
    upsertSetting("metadata_base_url", database.directory, admin);
    const result = await runImportMetadataAction("ja");
    if (!isActionFailure(result)) throw new Error("Missing metadata was accepted");
    expect(result.status).toBe(503);
    expect(result.data).toEqual({ message: messagesByLocale.ja.metadataImportUnavailable.replace("{file}", "metadata/all-documents.json") });
  });

  it("does not import earlier documents when a later document has an invalid format", async () => {
    const metadata = join(database.directory, "metadata");
    for (const book of ["first", "second"]) mkdirSync(join(metadata, book), { recursive: true });
    writeFileSync(join(metadata, "all-documents.json"), JSON.stringify({ documents: [{ folderName: "first" }, { folderName: "second" }] }));
    writeFileSync(join(metadata, "first", "metadata.json"), JSON.stringify({ pages: [{ fileName: "1.png" }] }));
    writeFileSync(join(metadata, "second", "metadata.json"), JSON.stringify({ pages: [null] }));
    upsertSetting("metadata_base_url", database.directory, admin);
    const result = await runImportMetadataAction("ja");
    if (!isActionFailure(result)) throw new Error("Invalid metadata was imported");
    expect(result.data).toEqual({ message: messagesByLocale.ja.metadataImportInvalidFormat.replace("{file}", "metadata/second/metadata.json") });
    expect(database.db.query("SELECT id FROM documents").all()).toEqual([]);
    expect(database.db.query("SELECT id FROM document_pages").all()).toEqual([]);
  });

  it.each([404, 200])("reports HTTP metadata failures without exposing the source URL: %s", async (status) => {
    const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (): Response => new Response("{broken", { status, headers: { "content-type": "application/json" } }) });
    try {
      upsertSetting("metadata_base_url", server.url.origin, admin);
      const result = await runImportMetadataAction("ja");
      if (!isActionFailure(result)) throw new Error("Invalid HTTP metadata was accepted");
      expect(result.status).toBe(status === 404 ? 503 : 400);
      expect(result.data).toEqual({ message: (status === 404 ? messagesByLocale.ja.metadataImportUnavailable : messagesByLocale.ja.metadataImportInvalidJson).replace("{file}", "metadata/all-documents.json") });
    } finally { server.stop(true); }
  });
});
