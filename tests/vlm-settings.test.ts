import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { maximumVlmImageBytes, maximumVlmTimeoutMs, retrieveVlmSettings } from "../src/lib/server/vlm/settings";
import { createMigratedTestDatabase, type MigratedTestDatabase } from "./helpers/test-database";

let fixture: MigratedTestDatabase;
beforeEach(() => {
  fixture = createMigratedTestDatabase("hanshiru-vlm-settings-");
  const now = new Date().toISOString();
  fixture.db.query("INSERT INTO users (id, login_id, display_name, role, password_hash, created_at, updated_at) VALUES ('admin', 'admin', 'Admin', 'admin', 'hash', ?, ?)").run(now, now);
});
afterEach(() => fixture.cleanup());

function setValue(key: string, value: string): void {
  fixture.db.query("INSERT INTO app_settings (key, value, updated_by_user_id, updated_at) VALUES (?, ?, 'admin', ?)").run(key, value, new Date().toISOString());
}

describe("VLM execution settings", () => {
  it("uses defaults when settings are absent", () => {
    expect(retrieveVlmSettings(fixture.db)).toEqual({
      baseUrl: "", modelId: "google/gemma-4-12B-it", timeoutMs: 30_000, imageFetchTimeoutMs: 10_000, imageMaxBytes: 10_485_760,
    });
  });

  it("trims endpoint and model and accepts the configured upper limits", () => {
    setValue("vlm_relation_base_url", " http://localhost:9379/v1 ");
    setValue("vlm_relation_model", " custom-model ");
    setValue("vlm_relation_timeout_ms", String(maximumVlmTimeoutMs));
    setValue("vlm_relation_image_fetch_timeout_ms", String(maximumVlmTimeoutMs));
    setValue("vlm_relation_image_max_bytes", String(maximumVlmImageBytes));
    expect(retrieveVlmSettings(fixture.db)).toEqual({
      baseUrl: "http://localhost:9379/v1", modelId: "custom-model", timeoutMs: 120_000, imageFetchTimeoutMs: 120_000, imageMaxBytes: 52_428_800,
    });
  });

  it.each(["", "0", "-1", "1.5", "NaN", "Infinity", "52428801"])("uses defaults for invalid stored limits: %s", (value) => {
    for (const key of ["vlm_relation_timeout_ms", "vlm_relation_image_fetch_timeout_ms", "vlm_relation_image_max_bytes"]) setValue(key, value);
    setValue("vlm_relation_model", " ");
    expect(retrieveVlmSettings(fixture.db)).toMatchObject({
      modelId: "google/gemma-4-12B-it", timeoutMs: 30_000, imageFetchTimeoutMs: 10_000, imageMaxBytes: 10_485_760,
    });
  });
});
