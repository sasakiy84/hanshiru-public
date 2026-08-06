import type { Database } from "bun:sqlite";
import { getDatabase } from "../src/lib/server/db";

type SeedCategory = {
  id: string;
  name: string;
  colorMain: string;
  colorBackground: string;
  colorText: string;
  sortOrder: number;
  isSelectable: boolean;
};

const seedCategories: SeedCategory[] = [
  { id: "cat-illustration", name: "illustration", colorMain: "rgb(17, 119, 51, 0.8)", colorBackground: "rgba(17, 119, 51, 0.1)", colorText: "white", sortOrder: 10, isSelectable: true },
  { id: "cat-photo", name: "photo", colorMain: "rgb(204, 102, 119, 0.8)", colorBackground: "rgba(26, 68, 40, 0.1)", colorText: "white", sortOrder: 20, isSelectable: true },
  { id: "cat-figure-caption", name: "figure_caption", colorMain: "rgb(221, 204, 119, 0.8)", colorBackground: "rgba(221, 204, 119, 0.1)", colorText: "white", sortOrder: 30, isSelectable: true },
  { id: "cat-main-text", name: "main_text", colorMain: "rgb(204, 102, 119, 0.8)", colorBackground: "rgba(51, 34, 136, 0.1)", colorText: "white", sortOrder: 40, isSelectable: true },
  { id: "cat-plain-text", name: "plain text", colorMain: "rgb(51, 34, 136, 0.8)", colorBackground: "rgba(51, 34, 136, 0.1)", colorText: "white", sortOrder: 50, isSelectable: true },
  { id: "cat-mark", name: "mark", colorMain: "rgb(153, 153, 51, 0.8)", colorBackground: "rgba(153, 153, 51, 0.1)", colorText: "white", sortOrder: 60, isSelectable: true },
  { id: "cat-fukidashi", name: "fukidashi", colorMain: "rgb(204, 102, 119, 0.8)", colorBackground: "rgba(204, 102, 119, 0.1)", colorText: "white", sortOrder: 70, isSelectable: true },
  { id: "cat-title", name: "title", colorMain: "rgb(136, 204, 238, 0.8)", colorBackground: "rgba(136, 204, 238, 0.1)", colorText: "white", sortOrder: 80, isSelectable: true },
  { id: "cat-manga", name: "manga", colorMain: "rgb(51, 34, 136, 0.8)", colorBackground: "rgba(51, 34, 136, 0.1)", colorText: "white", sortOrder: 90, isSelectable: true },
  { id: "cat-map", name: "map", colorMain: "rgb(26, 68, 40, 0.8)", colorBackground: "rgba(17, 119, 51, 0.1)", colorText: "white", sortOrder: 100, isSelectable: true },
  { id: "cat-graph", name: "graph", colorMain: "rgb(17, 119, 51, 0.8)", colorBackground: "rgba(17, 119, 51, 0.1)", colorText: "white", sortOrder: 110, isSelectable: true },
  { id: "cat-diagram", name: "diagram", colorMain: "rgb(17, 119, 51, 0.8)", colorBackground: "rgba(17, 119, 51, 0.1)", colorText: "white", sortOrder: 120, isSelectable: true },
  { id: "cat-table", name: "table", colorMain: "rgb(153, 153, 51, 0.8)", colorBackground: "rgba(153, 153, 51, 0.1)", colorText: "white", sortOrder: 130, isSelectable: true },
  { id: "cat-miscellaneous", name: "miscellaneous", colorMain: "rgb(17, 119, 51, 0.8)", colorBackground: "rgba(17, 119, 51, 0.1)", colorText: "white", sortOrder: 140, isSelectable: true },
  { id: "cat-complex", name: "complex", colorMain: "rgb(17, 119, 51, 0.8)", colorBackground: "rgba(17, 119, 51, 0.1)", colorText: "white", sortOrder: 150, isSelectable: false },
  { id: "cat-cover", name: "cover", colorMain: "rgb(51, 34, 136, 0.8)", colorBackground: "rgba(51, 34, 136, 0.1)", colorText: "white", sortOrder: 160, isSelectable: true },
  { id: "cat-note", name: "note", colorMain: "rgb(17, 119, 51, 0.8)", colorBackground: "rgba(17, 119, 51, 0.1)", colorText: "white", sortOrder: 170, isSelectable: true },
  { id: "cat-abandon", name: "abandon", colorMain: "rgb(68, 170, 153, 0.8)", colorBackground: "rgba(68, 170, 153, 0.1)", colorText: "white", sortOrder: 180, isSelectable: true },
  { id: "cat-figure", name: "figure", colorMain: "rgb(221, 221, 221, 0.8)", colorBackground: "rgba(17, 119, 51, 0.1)", colorText: "white", sortOrder: 190, isSelectable: true },
  { id: "cat-toc", name: "toc", colorMain: "rgb(17, 119, 51, 0.8)", colorBackground: "rgba(17, 119, 51, 0.1)", colorText: "white", sortOrder: 200, isSelectable: true },
  { id: "cat-table-caption", name: "table_caption", colorMain: "rgb(204, 102, 119, 0.8)", colorBackground: "rgba(204, 102, 119, 0.1)", colorText: "white", sortOrder: 210, isSelectable: true },
  { id: "cat-isolate-formula", name: "isolate_formula", colorMain: "rgb(136, 34, 85, 0.8)", colorBackground: "rgba(136, 34, 85, 0.1)", colorText: "white", sortOrder: 220, isSelectable: true },
  { id: "cat-formula-caption", name: "formula_caption", colorMain: "rgb(170, 68, 153, 0.8)", colorBackground: "rgba(170, 68, 153, 0.1)", colorText: "white", sortOrder: 230, isSelectable: true },
  { id: "cat-uncategorized", name: "", colorMain: "rgb(221, 221, 221, 0.8)", colorBackground: "rgba(221, 221, 221, 0.1)", colorText: "black", sortOrder: 240, isSelectable: false },
];

export function seedDefaultCategories(db: Database = getDatabase()): number {
  const now = new Date().toISOString();
  const insert = db.query(
    `INSERT INTO annotation_categories
       (id, name, color_main, color_background, color_text, description_markdown, sort_order, is_selectable, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, '', ?, ?, ?, ?)
     ON CONFLICT DO NOTHING`,
  );

  db.run("BEGIN IMMEDIATE");
  try {
    for (const category of seedCategories) {
      insert.run(
        category.id,
        category.name,
        category.colorMain,
        category.colorBackground,
        category.colorText,
        category.sortOrder,
        category.isSelectable ? 1 : 0,
        now,
        now,
      );
    }
    db.run("COMMIT");
  } catch (caught) {
    if (db.inTransaction) db.run("ROLLBACK");
    throw caught;
  }
  return seedCategories.length;
}

if (import.meta.main) {
  console.log(`seeded categories: ${seedDefaultCategories()}`);
}
