import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scryptSync } from "node:crypto";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { Database } from "bun:sqlite";
import { verifyPassword } from "../src/lib/server/password";

describe("initial admin CLI", () => {
  it("creates an admin with a scrypt password hash and rejects duplicate login_id", async () => {
    const directory = mkdtempSync(join(tmpdir(), "hanshiru-admin-cli-"));
    const databasePath = join(directory, "app.sqlite");
    try {
      const migrate = spawnSync("bun", ["scripts/migrate.ts"], {
        cwd: process.cwd(),
        env: { ...process.env, DATABASE_URL: databasePath },
        encoding: "utf8"
      });
      expect(migrate.status).toBe(0);

      const create = spawnSync("bun", ["scripts/create-admin.ts", "--login-id", "admin", "--display-name", "Admin User", "--password", "change-me"], {
        cwd: process.cwd(),
        env: { ...process.env, DATABASE_URL: databasePath },
        encoding: "utf8"
      });
      expect(create.status).toBe(0);
      expect(create.stdout).toContain("admin created: admin");

      const duplicate = spawnSync("bun", ["scripts/create-admin.ts", "--login-id", "admin", "--display-name", "Second Admin", "--password", "change-me"], {
        cwd: process.cwd(),
        env: { ...process.env, DATABASE_URL: databasePath },
        encoding: "utf8"
      });
      expect(duplicate.status).toBe(1);
      expect(duplicate.stderr).toContain("login_id already exists: admin");

      const db = new Database(databasePath, { readonly: true });
      try {
        const user = db.query<{ login_id: string; display_name: string; role: string; password_hash: string }, []>("SELECT login_id, display_name, role, password_hash FROM users").get();
        if (user === null) throw new Error("admin user was not created");
        expect(user).toMatchObject({ login_id: "admin", display_name: "Admin User", role: "admin" });
        expect(user.password_hash).toMatch(/^scrypt\$N=16384,r=8,p=1,l=64\$/);
        expect(await verifyPassword("change-me", user.password_hash)).toEqual({ valid: true, needsRehash: false });
      } finally {
        db.close();
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe("password hashing", () => {
  it("verifies scrypt hashes and asks for rehash when parameters are weaker than current settings", async () => {
    const salt = Buffer.from("0123456789abcdef");
    const weakKey = scryptSync("secret", salt, 64, { N: 4096, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
    const weakHash = `scrypt$N=4096,r=8,p=1,l=64$${salt.toString("base64url")}$${weakKey.toString("base64url")}`;

    expect(await verifyPassword("secret", weakHash)).toEqual({ valid: true, needsRehash: true });
    expect(await verifyPassword("wrong", weakHash)).toEqual({ valid: false, needsRehash: false });
    expect(await verifyPassword("secret", "not-a-supported-hash")).toEqual({ valid: false, needsRehash: false });
  });
});
