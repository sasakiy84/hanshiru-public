import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isRedirect } from "@sveltejs/kit";
import { actions } from "../src/routes/admin/import-sources/+page.server";
import {
  listImportSources,
  retrieveImportSource,
} from "../src/lib/server/repositories/imports";
import { messagesByLocale } from "../src/lib/i18n/messages";
import {
  createMigratedTestDatabase,
  type MigratedTestDatabase,
} from "./helpers/test-database";
import type { CurrentUser } from "../src/lib/types/domain";

const admin: CurrentUser = {
  id: "admin-user",
  loginId: "admin",
  displayName: "Admin",
  role: "admin",
  locale: "ja",
};
let fixture: MigratedTestDatabase;
let root: string;
beforeEach(() => {
  fixture = createMigratedTestDatabase("hanshiru-annotation-root-");
  root = join(fixture.directory, "annotations");
  mkdirSync(root);
  fixture.db
    .query(
      "INSERT INTO users(id,login_id,display_name,role,password_hash,created_at,updated_at) VALUES('admin-user','admin','Admin','admin','hash',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",
    )
    .run();
});
afterEach(() => fixture.cleanup());
async function save(
  directory: string,
  user: CurrentUser = admin,
): Promise<unknown> {
  return await actions.save!({
    request: new Request("http://example.test/admin/import-sources?/save", {
      method: "POST",
      body: new URLSearchParams({ annotationRootDirectory: directory }),
    }),
    locals: { currentUser: user, messages: messagesByLocale.ja },
  } as Parameters<NonNullable<typeof actions.save>>[0]);
}

describe("annotation root directory", () => {
  it("discovers only immediate source directories without parsing their JSON", async () => {
    mkdirSync(join(root, "gpt", "nested"), { recursive: true });
    mkdirSync(join(root, "azure"));
    mkdirSync(join(root, ".hidden"));
    writeFileSync(join(root, "notes.json"), "not JSON");
    writeFileSync(join(root, "gpt", "broken.json"), "not JSON");
    symlinkSync(fixture.directory, join(root, "outside"));
    expect(await save(root)).toMatchObject({ ok: true });
    expect(
      listImportSources(fixture.db).map(({ id, name }) => ({ id, name })),
    ).toEqual([
      { id: "azure", name: "azure" },
      { id: "gpt", name: "gpt" },
    ]);
    expect(retrieveImportSource("../outside", fixture.db)).toBeNull();
    expect(retrieveImportSource("gpt/nested", fixture.db)).toBeNull();
    expect(
      fixture.db
        .query(
          "SELECT name FROM sqlite_master WHERE name='annotation_import_sources'",
        )
        .get(),
    ).toBeNull();
  });

  it("reflects added and removed source folders on the next listing", async () => {
    await save(root);
    expect(listImportSources(fixture.db)).toEqual([]);
    mkdirSync(join(root, "new-model"));
    expect(listImportSources(fixture.db).map((source) => source.id)).toEqual([
      "new-model",
    ]);
    rmSync(join(root, "new-model"), { recursive: true });
    expect(listImportSources(fixture.db)).toEqual([]);
  });

  it("rejects unavailable roots while keeping the configured root", async () => {
    await save(root);
    expect(await save(join(root, "missing"))).toMatchObject({ status: 400 });
    expect(
      fixture.db
        .query(
          "SELECT value FROM app_settings WHERE key='annotation_root_directory'",
        )
        .get(),
    ).toEqual({ value: root });
  });

  it("allows disabling the root without changing shared files", async () => {
    mkdirSync(join(root, "model"));
    await save(root);
    expect(await save("")).toMatchObject({ ok: true });
    expect(listImportSources(fixture.db)).toEqual([]);
    expect(await save(root)).toMatchObject({ ok: true });
    expect(listImportSources(fixture.db)).toHaveLength(1);
  });

  it("keeps the page usable when a configured directory becomes unavailable", async () => {
    await save(root);
    rmSync(root, { recursive: true });
    expect(listImportSources(fixture.db)).toEqual([]);
  });

  it("rejects a non-admin before updating the root", async () => {
    await expect(save(root, { ...admin, role: "annotator" })).rejects.toSatisfy(
      isRedirect,
    );
    expect(fixture.db.query("SELECT key FROM app_settings").all()).toEqual([]);
  });
});
