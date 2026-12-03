import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isActionFailure, isRedirect } from "@sveltejs/kit";
import { actions } from "../src/routes/admin/settings/+page.server";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { isRecord } from "../src/lib/annotation/annotation-payload";
import { parseMetadataImportPreview } from "../src/lib/metadata-import-preview";
import {
  createMigratedTestDatabase,
  type MigratedTestDatabase,
} from "./helpers/test-database";
import type {
  CurrentUser,
  MetadataImportPreview,
} from "../src/lib/types/domain";

const admin: CurrentUser = {
  id: "admin",
  loginId: "admin",
  displayName: "Admin",
  role: "admin",
  locale: "ja",
};
let fixture: MigratedTestDatabase;
beforeEach(() => {
  fixture = createMigratedTestDatabase("hanshiru-metadata-confirmation-");
  fixture.db
    .query(
      "INSERT INTO users(id,login_id,display_name,role,password_hash,created_at,updated_at)VALUES('admin','admin','Admin','admin','hash',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",
    )
    .run();
  mkdirSync(join(fixture.directory, "metadata", "book"), { recursive: true });
  writeFileSync(
    join(fixture.directory, "metadata", "all-documents.json"),
    JSON.stringify({ documents: [{ folderName: "book", title: "Book" }] }),
  );
  writeFileSync(
    join(fixture.directory, "metadata", "book", "metadata.json"),
    JSON.stringify({ pages: [{ fileName: "1.jpeg" }] }),
  );
});
afterEach(() => fixture.cleanup());
async function invoke(
  action: "previewMetadata" | "importMetadata",
  values: Record<string, string> = {},
  user = admin,
): Promise<unknown> {
  return await actions[action]!({
    request: new Request(`http://example.test/admin/settings?/${action}`, {
      method: "POST",
      body: new URLSearchParams({
        metadata_base_url: fixture.directory,
        ...values,
      }),
    }),
    locals: { currentUser: user, locale: "ja", messages: messagesByLocale.ja },
  } as Parameters<NonNullable<typeof actions.previewMetadata>>[0]);
}
async function inspect(): Promise<MetadataImportPreview> {
  const result = await invoke("previewMetadata");
  const preview = parseMetadataImportPreview(
    isRecord(result) ? result.preview : null,
  );
  if (preview === null) throw new Error("Preview failed");
  return preview;
}

describe("metadata confirmation actions", () => {
  it("does not register any documents until the reviewed changes are confirmed", async () => {
    const preview = await inspect();
    expect(preview.counts.documents.added).toBe(1);
    expect(fixture.db.query("SELECT id FROM documents").all()).toEqual([]);
    expect(fixture.db.query("SELECT key FROM app_settings").all()).toEqual([]);
    expect(
      await invoke("importMetadata", {
        previewFingerprint: preview.fingerprint,
      }),
    ).toMatchObject({ ok: true });
    expect(fixture.db.query("SELECT folder_name FROM documents").all()).toEqual(
      [{ folder_name: "book" }],
    );
    expect(
      fixture.db.query("SELECT file_name FROM document_pages").all(),
    ).toEqual([{ file_name: "1.jpeg" }]);
  });

  it("rejects an immediate import without a preview fingerprint", async () => {
    expect(await invoke("importMetadata")).toMatchObject({
      status: 400,
      data: { message: messagesByLocale.ja.metadataConfirmationRequired },
    });
    expect(fixture.db.query("SELECT id FROM documents").all()).toEqual([]);
  });

  it("requires a new preview when a metadata file changes", async () => {
    const preview = await inspect();
    writeFileSync(
      join(fixture.directory, "metadata", "book", "metadata.json"),
      JSON.stringify({
        title: "Unreviewed title",
        pages: [{ fileName: "1.jpeg" }],
      }),
    );
    const result = await invoke("importMetadata", {
      previewFingerprint: preview.fingerprint,
    });
    expect(isActionFailure(result)).toBe(true);
    expect(result).toMatchObject({
      status: 409,
      data: { message: messagesByLocale.ja.metadataImportChanged },
    });
    expect(fixture.db.query("SELECT id FROM documents").all()).toEqual([]);
    const refreshed = await inspect();
    expect(
      await invoke("importMetadata", {
        previewFingerprint: refreshed.fingerprint,
      }),
    ).toMatchObject({ ok: true });
    expect(fixture.db.query("SELECT title FROM documents").get()).toEqual({
      title: "Unreviewed title",
    });
  });

  it("rejects non-admin preview and confirmation requests", async () => {
    for (const action of ["previewMetadata", "importMetadata"] as const) {
      await expect(
        invoke(action, {}, { ...admin, role: "annotator" }),
      ).rejects.toSatisfy(isRedirect);
    }
  });

  it("returns a controlled failure for malformed form bodies", async () => {
    const response = await actions.previewMetadata!({
      request: new Request(
        "http://example.test/admin/settings?/previewMetadata",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}",
        },
      ),
      locals: { currentUser: admin, messages: messagesByLocale.ja },
    } as Parameters<NonNullable<typeof actions.previewMetadata>>[0]);
    expect(response).toMatchObject({
      status: 400,
      data: { message: messagesByLocale.ja.invalidPayload },
    });
  });
});
