BEGIN IMMEDIATE;

ALTER TABLE annotation_nodes ADD COLUMN consideration_memo TEXT;
ALTER TABLE annotation_nodes ADD COLUMN consideration_created_by_user_id TEXT REFERENCES users(id);
ALTER TABLE annotation_nodes ADD COLUMN consideration_created_at TEXT CHECK (
  (consideration_memo IS NULL AND consideration_created_by_user_id IS NULL AND consideration_created_at IS NULL)
  OR
  (node_type = 'box' AND consideration_memo IS NOT NULL AND consideration_created_by_user_id IS NOT NULL AND consideration_created_at IS NOT NULL)
);

COMMIT;
