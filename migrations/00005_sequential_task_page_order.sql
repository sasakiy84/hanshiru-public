-- task page の表示順を、文書の物理ページ番号から独立した1始まりの連番にする。
WITH ranked_task_pages AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY task_id
      ORDER BY task_page_order, created_at, id
    ) AS sequential_order
  FROM annotation_task_pages
)
UPDATE annotation_task_pages
SET task_page_order = (
  SELECT sequential_order
  FROM ranked_task_pages
  WHERE ranked_task_pages.id = annotation_task_pages.id
);
