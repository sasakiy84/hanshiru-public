import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { Database } from "bun:sqlite";
import { describe, expect, it } from "vitest";
import { seedDefaultCategories } from "../scripts/seed-categories";

function createSchema(): Database {
  const db = new Database(":memory:");
  db.run(readFileSync("migrations/00010_current_baseline.sql", "utf8"));
  db.run(readFileSync("migrations/00011_annotation_source_directories.sql", "utf8"));
  return db;
}

describe("default category seed", () => {
  it("runs as a standalone script", () => {
    const directory = mkdtempSync(join(tmpdir(), "hanshiru-category-seed-"));
    const databasePath = join(directory, "app.sqlite");
    const db = new Database(databasePath);
    try {
      db.run(readFileSync("migrations/00010_current_baseline.sql", "utf8"));
  db.run(readFileSync("migrations/00011_annotation_source_directories.sql", "utf8"));
      db.query("INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (10, 'current_baseline', 'test', ?)").run(new Date().toISOString());
  db.query("INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (11, 'annotation_source_directories', 'test', ?)").run(new Date().toISOString());
  db.run(readFileSync("migrations/00012_box_considerations.sql", "utf8"));
  db.query("INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (12, 'box_considerations', 'test', ?)").run(new Date().toISOString());
    } finally {
      db.close();
    }

    try {
      const result = spawnSync("bun", ["scripts/seed-categories.ts"], {
        cwd: process.cwd(),
        env: { ...process.env, DATABASE_URL: databasePath },
        encoding: "utf8",
      });
      expect(result.status).toBe(0);
      expect(result.stdout).toContain("seeded categories: 24");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("creates the 24 default categories", () => {
    const db = createSchema();
    try {
      expect(seedDefaultCategories(db)).toBe(24);
      expect(
        db
          .query<
            { count: number },
            []
          >("SELECT COUNT(*) AS count FROM annotation_categories")
          .get()?.count,
      ).toBe(24);
      expect(
        db
          .query<
            { id: string; is_selectable: number },
            [string]
          >("SELECT id, is_selectable FROM annotation_categories WHERE name = ?")
          .get("title"),
      ).toEqual({ id: "cat-title", is_selectable: 1 });
    } finally {
      db.close();
    }
  });

  it("keeps existing category customizations when rerun", () => {
    const db = createSchema();
    try {
      seedDefaultCategories(db);
      db.query(
        "UPDATE annotation_categories SET name = 'headline', color_main = '#123456' WHERE id = 'cat-title'",
      ).run();

      seedDefaultCategories(db);

      expect(
        db
          .query<
            { name: string; color_main: string },
            []
          >("SELECT name, color_main FROM annotation_categories WHERE id = 'cat-title'")
          .get(),
      ).toEqual({ name: "headline", color_main: "#123456" });
      expect(
        db
          .query<
            { count: number },
            []
          >("SELECT COUNT(*) AS count FROM annotation_categories")
          .get()?.count,
      ).toBe(24);
    } finally {
      db.close();
    }
  });
});
