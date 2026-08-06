import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { Database } from "bun:sqlite";
import { describe, expect, it } from "vitest";
import { seedDefaultCategories } from "../scripts/seed-categories";
import { validateMutableTaskGraphMigration } from "../scripts/validate-mutable-task-graph-migration";

function createSchema(): Database {
  const db = new Database(":memory:");
  db.run(readFileSync("migrations/00001_initial.sql", "utf8"));
  db.run(readFileSync("migrations/00002_annotation_graph.sql", "utf8"));
  db.run(readFileSync("migrations/00003_graph_multi_types.sql", "utf8"));
  validateMutableTaskGraphMigration(db);
  db.run(readFileSync("migrations/00004_mutable_task_graph.sql", "utf8"));
  db.run(readFileSync("migrations/00005_sequential_task_page_order.sql", "utf8"));
  db.run(readFileSync("migrations/00006_user_activity_logs.sql", "utf8"));
  return db;
}

describe("default category seed", () => {
  it("runs as a standalone script", () => {
    const directory = mkdtempSync(join(tmpdir(), "hanshiru-category-seed-"));
    const databasePath = join(directory, "app.sqlite");
    const db = new Database(databasePath);
    try {
      db.run(readFileSync("migrations/00001_initial.sql", "utf8"));
      db.run(readFileSync("migrations/00002_annotation_graph.sql", "utf8"));
      db.run(readFileSync("migrations/00003_graph_multi_types.sql", "utf8"));
      validateMutableTaskGraphMigration(db);
      db.run(readFileSync("migrations/00004_mutable_task_graph.sql", "utf8"));
      db.run(readFileSync("migrations/00005_sequential_task_page_order.sql", "utf8"));
      db.run(readFileSync("migrations/00006_user_activity_logs.sql", "utf8"));
      const now = new Date().toISOString();
      db.query(
        "INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (1, 'initial', 'test', ?), (2, 'annotation_graph', 'test', ?), (3, 'graph_multi_types', 'test', ?), (4, 'mutable_task_graph', 'test', ?), (5, 'sequential_task_page_order', 'test', ?), (6, 'user_activity_logs', 'test', ?)",
      ).run(now, now, now, now, now, now);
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
        db.query<{ count: number }, []>(
          "SELECT COUNT(*) AS count FROM annotation_categories",
        ).get()?.count,
      ).toBe(24);
      expect(
        db.query<{ id: string; is_selectable: number }, [string]>(
          "SELECT id, is_selectable FROM annotation_categories WHERE name = ?",
        ).get("title"),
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
        db.query<{ name: string; color_main: string }, []>(
          "SELECT name, color_main FROM annotation_categories WHERE id = 'cat-title'",
        ).get(),
      ).toEqual({ name: "headline", color_main: "#123456" });
      expect(
        db.query<{ count: number }, []>(
          "SELECT COUNT(*) AS count FROM annotation_categories",
        ).get()?.count,
      ).toBe(24);
    } finally {
      db.close();
    }
  });
});
