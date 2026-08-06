import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isHttpError } from "@sveltejs/kit";
import { listTaskPageTargetSummaries } from "../src/lib/server/repositories/tasks";
import type { CurrentUser } from "../src/lib/types/domain";
import {
  createMigratedTestDatabase,
  type MigratedTestDatabase,
} from "./helpers/test-database";

const assignee: CurrentUser = {
  id: "assignee",
  loginId: "assignee",
  displayName: "Assignee",
  role: "annotator",
  locale: "ja",
};
const outsider: CurrentUser = {
  id: "outsider",
  loginId: "outsider",
  displayName: "Outsider",
  role: "annotator",
  locale: "ja",
};
let fixture: MigratedTestDatabase;

beforeEach(() => {
  fixture = createMigratedTestDatabase("hanshiru-target-pages-", 6);
  const now = new Date().toISOString();
  fixture.db
    .query(
      "INSERT INTO users (id, login_id, display_name, role, password_hash, created_at, updated_at) VALUES ('assignee', 'assignee', 'Assignee', 'annotator', 'hash', ?, ?), ('outsider', 'outsider', 'Outsider', 'annotator', 'hash', ?, ?)",
    )
    .run(now, now, now, now);
  fixture.db
    .query(
      "INSERT INTO documents (id, folder_name, title, thumbnail_file_name, page_count) VALUES ('doc', 'folder', 'Document', '1.jpg', 2)",
    )
    .run();
  fixture.db
    .query(
      "INSERT INTO document_pages (id, document_id, file_name, page_order, width, height) VALUES ('p1', 'doc', '1.jpg', 1, 100, 200), ('p2', 'doc', '2.jpg', 2, NULL, NULL)",
    )
    .run();
  fixture.db
    .query(
      "INSERT INTO annotation_tasks (id, document_id, assignee_user_id, workflow_status, created_at, updated_at) VALUES ('task', 'doc', 'assignee', 'pending', ?, ?)",
    )
    .run(now, now);
  fixture.db
    .query(
      "INSERT INTO annotation_task_pages (id, task_id, document_page_id, task_page_order, created_at) VALUES ('tp2', 'task', 'p2', 2, ?), ('tp1', 'task', 'p1', 1, ?)",
    )
    .run(now, now);
  fixture.db
    .query(
      `INSERT INTO annotation_nodes
        (annotation_task_page_id, node_type, node_id, node_order, x1_normalized, y1_normalized, x2_normalized, y2_normalized, confidence, text)
       VALUES
        ('tp1', 'box', 'box-1', 0, 0.1, 0.1, 0.2, 0.2, 1, 'Box'),
        ('tp1', 'group', 'group-1', 1, NULL, NULL, NULL, NULL, NULL, NULL)`,
    )
    .run();
});

afterEach(() => fixture.cleanup());

describe("task page target summaries", () => {
  it("counts only boxes and preserves task page order and image dimensions", () => {
    const summaries = listTaskPageTargetSummaries(
      "task",
      assignee,
      fixture.db,
    );

    expect(summaries).toEqual([
      {
        taskPage: expect.objectContaining({ id: "tp1", taskPageOrder: 1 }),
        imageWidth: 100,
        imageHeight: 200,
        boxCount: 1,
      },
      {
        taskPage: expect.objectContaining({ id: "tp2", taskPageOrder: 2 }),
        imageWidth: null,
        imageHeight: null,
        boxCount: 0,
      },
    ]);
  });

  it("rejects users who cannot view the task", () => {
    try {
      listTaskPageTargetSummaries("task", outsider, fixture.db);
      throw new Error("expected task access to be rejected");
    } catch (caught) {
      expect(isHttpError(caught)).toBe(true);
      if (isHttpError(caught)) expect(caught.status).toBe(403);
    }
  });
});
