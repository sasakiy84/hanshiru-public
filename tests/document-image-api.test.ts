import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { GET } from "../src/routes/media/documents/[documentFolder]/[pageFileName]/+server";
import type { CurrentUser } from "../src/lib/types/domain";
import {
  createMigratedTestDatabase,
  type MigratedTestDatabase,
} from "./helpers/test-database";

const user: CurrentUser = {
  id: "user",
  loginId: "user",
  displayName: "User",
  role: "annotator",
  locale: "ja",
};

let fixture: MigratedTestDatabase;
let previousDatasetRoot: string | undefined;

beforeEach(() => {
  fixture = createMigratedTestDatabase("hanshiru-document-image-api-");
  previousDatasetRoot = process.env.HANSHIRU_IMAGE_ROOT;
  process.env.HANSHIRU_IMAGE_ROOT = join(fixture.directory, "datasets", "images");
  mkdirSync(join(process.env.HANSHIRU_IMAGE_ROOT, "doc"), {
    recursive: true,
  });
  writeFileSync(
    join(process.env.HANSHIRU_IMAGE_ROOT, "doc", "1.jpg"),
    new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
  );

  fixture.db
    .query(
      "INSERT INTO users (id, login_id, display_name, role, password_hash, created_at, updated_at) VALUES ('user', 'user', 'User', 'annotator', 'hash', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)",
    )
    .run();
  fixture.db
    .query(
      "INSERT INTO documents (id, folder_name, title, thumbnail_file_name, page_count) VALUES ('doc', 'doc', 'Document', '1.jpg', 1)",
    )
    .run();
  fixture.db
    .query(
      "INSERT INTO document_pages (id, document_id, file_name, page_order, width, height) VALUES ('page', 'doc', '1.jpg', 1, 100, 200)",
    )
    .run();
});

afterEach(() => {
  if (previousDatasetRoot === undefined) {
    delete process.env.HANSHIRU_IMAGE_ROOT;
  } else {
    process.env.HANSHIRU_IMAGE_ROOT = previousDatasetRoot;
  }
  fixture.cleanup();
});

describe("authenticated document image endpoint", () => {
  it("uses the configured image directory directly without an images subdirectory", async () => {
    const directRoot = join(fixture.directory, "shared-medium");
    mkdirSync(join(directRoot, "doc"), { recursive: true });
    writeFileSync(join(directRoot, "doc", "1.jpg"), new Uint8Array([1, 2, 3]));
    fixture.db.query("INSERT INTO app_settings (key,value,updated_by_user_id,updated_at) VALUES ('image_root_directory',?,'user',CURRENT_TIMESTAMP)").run(directRoot);
    const response = await requestImage(user, "doc", "1.jpg");
    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });
  it("returns 401 without exposing an image to an anonymous request", async () => {
    const response = await requestImage(null, "doc", "1.jpg");

    expect(response.status).toBe(401);
    expect(await response.text()).toBe("");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("returns a private same-origin image to an authenticated user", async () => {
    const response = await requestImage(user, "doc", "1.jpg");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(response.headers.get("cache-control")).toBe("private, no-cache");
    expect(response.headers.get("cross-origin-resource-policy")).toBe(
      "same-origin",
    );
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(
      new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
    );
  });

  it("does not serve a file that is not registered as the requested document page", async () => {
    writeFileSync(
      join(process.env.HANSHIRU_IMAGE_ROOT!, "doc", "secret.jpg"),
      new Uint8Array([1, 2, 3]),
    );

    const response = await requestImage(user, "doc", "secret.jpg");

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
  });

  it("revalidates a private cached image with its ETag", async () => {
    const firstResponse = await requestImage(user, "doc", "1.jpg");
    const etag = firstResponse.headers.get("etag");
    if (etag === null) throw new Error("image ETag was not returned");

    const revalidatedResponse = await requestImage(
      user,
      "doc",
      "1.jpg",
      new Headers({ "if-none-match": etag }),
    );

    expect(revalidatedResponse.status).toBe(304);
    expect(await revalidatedResponse.text()).toBe("");
    expect(revalidatedResponse.headers.get("etag")).toBe(etag);
  });
});

async function requestImage(
  currentUser: CurrentUser | null,
  documentFolder: string,
  pageFileName: string,
  headers?: Headers,
): Promise<Response> {
  return (await GET({
    request: new Request(
      `http://example.test/media/documents/${encodeURIComponent(documentFolder)}/${encodeURIComponent(pageFileName)}`,
      { headers },
    ),
    locals: { currentUser, messages: messagesByLocale.ja },
    params: { documentFolder, pageFileName },
  } as Parameters<typeof GET>[0])) as Response;
}
