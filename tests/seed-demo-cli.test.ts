import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("demo seed CLI", () => {
  it("reaches the admin check without SvelteKit-generated aliases", () => {
    const directory = mkdtempSync(join(tmpdir(), "hanshiru-demo-seed-"));
    directories.push(directory);
    const tsconfigPath = join(directory, "tsconfig.json");
    writeFileSync(tsconfigPath, JSON.stringify({ compilerOptions: {} }));
    const environment = {
      ...process.env,
      DATABASE_URL: join(directory, "demo.sqlite"),
      HANSHIRU_IMAGE_ROOT: join(process.cwd(), "demo-data", "dataset", "images"),
    };
    const migrate = spawnSync("bun", ["scripts/migrate.ts"], {
      cwd: process.cwd(),
      env: environment,
      encoding: "utf8",
    });
    expect(migrate.status, migrate.stderr).toBe(0);

    const seed = spawnSync("bun", ["--tsconfig-override", tsconfigPath, "scripts/seed-demo.ts"], {
      cwd: process.cwd(),
      env: environment,
      encoding: "utf8",
    });

    expect(seed.status).toBe(1);
    expect(seed.stderr).toContain("admin user is required");
    expect(seed.stderr).not.toContain("Cannot find module '$lib/");
  });
});
