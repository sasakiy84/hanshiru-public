BEGIN IMMEDIATE;

ALTER TABLE annotation_tasks ADD COLUMN annotation_state_version INTEGER NOT NULL DEFAULT 0 CHECK (annotation_state_version >= 0);
CREATE UNIQUE INDEX annotation_task_pages_task_id_id_uq ON annotation_task_pages(task_id, id);

CREATE TABLE annotation_nodes_current (
  annotation_task_page_id TEXT NOT NULL REFERENCES annotation_task_pages(id) ON DELETE CASCADE,
  node_type TEXT NOT NULL CHECK (node_type IN ('box', 'group')),
  node_id TEXT NOT NULL,
  node_order INTEGER NOT NULL CHECK (node_order >= 0),
  x1_normalized REAL,
  y1_normalized REAL,
  x2_normalized REAL,
  y2_normalized REAL,
  confidence REAL,
  text TEXT,
  PRIMARY KEY (annotation_task_page_id, node_type, node_id),
  CHECK (
    (node_type = 'box'
      AND x1_normalized IS NOT NULL AND y1_normalized IS NOT NULL
      AND x2_normalized IS NOT NULL AND y2_normalized IS NOT NULL
      AND confidence IS NOT NULL
      AND x1_normalized BETWEEN 0 AND 1 AND y1_normalized BETWEEN 0 AND 1
      AND x2_normalized BETWEEN 0 AND 1 AND y2_normalized BETWEEN 0 AND 1
      AND x1_normalized <= x2_normalized AND y1_normalized <= y2_normalized)
    OR
    (node_type = 'group'
      AND x1_normalized IS NULL AND y1_normalized IS NULL
      AND x2_normalized IS NULL AND y2_normalized IS NULL
      AND confidence IS NULL AND text IS NULL)
  )
);

CREATE TABLE annotation_box_categories_current (
  annotation_task_page_id TEXT NOT NULL,
  node_type TEXT NOT NULL DEFAULT 'box' CHECK (node_type = 'box'),
  node_id TEXT NOT NULL,
  category_id TEXT NOT NULL REFERENCES annotation_categories(id),
  member_order INTEGER NOT NULL CHECK (member_order >= 0),
  PRIMARY KEY (annotation_task_page_id, node_id, category_id),
  UNIQUE (annotation_task_page_id, node_id, member_order),
  FOREIGN KEY (annotation_task_page_id, node_type, node_id)
    REFERENCES annotation_nodes_current(annotation_task_page_id, node_type, node_id) ON DELETE CASCADE
);

CREATE TABLE annotation_graph_group_type_members_current (
  annotation_task_page_id TEXT NOT NULL,
  node_type TEXT NOT NULL DEFAULT 'group' CHECK (node_type = 'group'),
  node_id TEXT NOT NULL,
  group_type_id TEXT NOT NULL REFERENCES annotation_group_types(id),
  member_order INTEGER NOT NULL CHECK (member_order >= 0),
  PRIMARY KEY (annotation_task_page_id, node_id, group_type_id),
  UNIQUE (annotation_task_page_id, node_id, member_order),
  FOREIGN KEY (annotation_task_page_id, node_type, node_id)
    REFERENCES annotation_nodes_current(annotation_task_page_id, node_type, node_id) ON DELETE CASCADE
);

CREATE TABLE annotation_graph_group_members_current (
  annotation_task_page_id TEXT NOT NULL,
  group_node_type TEXT NOT NULL DEFAULT 'group' CHECK (group_node_type = 'group'),
  group_node_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  member_node_type TEXT NOT NULL CHECK (member_node_type IN ('box', 'group')),
  member_node_id TEXT NOT NULL,
  member_order INTEGER NOT NULL CHECK (member_order >= 0),
  PRIMARY KEY (annotation_task_page_id, member_id),
  UNIQUE (annotation_task_page_id, group_node_id, member_order),
  FOREIGN KEY (annotation_task_page_id, group_node_type, group_node_id)
    REFERENCES annotation_nodes_current(annotation_task_page_id, node_type, node_id) ON DELETE CASCADE,
  FOREIGN KEY (annotation_task_page_id, member_node_type, member_node_id)
    REFERENCES annotation_nodes_current(annotation_task_page_id, node_type, node_id) ON DELETE CASCADE,
  CHECK (group_node_type <> member_node_type OR group_node_id <> member_node_id)
);

CREATE TABLE annotation_relations_current (
  task_id TEXT NOT NULL REFERENCES annotation_tasks(id) ON DELETE CASCADE,
  relation_id TEXT NOT NULL,
  source_task_page_id TEXT NOT NULL,
  source_node_type TEXT NOT NULL CHECK (source_node_type IN ('box', 'group')),
  source_node_id TEXT NOT NULL,
  target_task_page_id TEXT NOT NULL,
  target_node_type TEXT NOT NULL CHECK (target_node_type IN ('box', 'group')),
  target_node_id TEXT NOT NULL,
  relation_type_key TEXT NOT NULL,
  relation_order INTEGER NOT NULL CHECK (relation_order >= 0),
  PRIMARY KEY (task_id, relation_id),
  UNIQUE (task_id, source_task_page_id, source_node_type, source_node_id, target_task_page_id, target_node_type, target_node_id, relation_type_key),
  FOREIGN KEY (task_id, source_task_page_id) REFERENCES annotation_task_pages(task_id, id) ON DELETE CASCADE,
  FOREIGN KEY (task_id, target_task_page_id) REFERENCES annotation_task_pages(task_id, id) ON DELETE CASCADE,
  FOREIGN KEY (source_task_page_id, source_node_type, source_node_id)
    REFERENCES annotation_nodes_current(annotation_task_page_id, node_type, node_id) ON DELETE CASCADE,
  FOREIGN KEY (target_task_page_id, target_node_type, target_node_id)
    REFERENCES annotation_nodes_current(annotation_task_page_id, node_type, node_id) ON DELETE CASCADE,
  CHECK (source_task_page_id <> target_task_page_id OR source_node_type <> target_node_type OR source_node_id <> target_node_id)
);

CREATE INDEX annotation_relations_source_page_idx ON annotation_relations_current(task_id, source_task_page_id);
CREATE INDEX annotation_relations_target_page_idx ON annotation_relations_current(task_id, target_task_page_id);

CREATE TABLE annotation_relation_type_members_current (
  task_id TEXT NOT NULL,
  relation_id TEXT NOT NULL,
  relation_type_id TEXT NOT NULL REFERENCES annotation_relation_types(id),
  member_order INTEGER NOT NULL CHECK (member_order >= 0),
  PRIMARY KEY (task_id, relation_id, relation_type_id),
  UNIQUE (task_id, relation_id, member_order),
  FOREIGN KEY (task_id, relation_id) REFERENCES annotation_relations_current(task_id, relation_id) ON DELETE CASCADE
);

CREATE TABLE task_workflow_events (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES annotation_tasks(id) ON DELETE CASCADE,
  actor_user_id TEXT NOT NULL REFERENCES users(id),
  event_code TEXT NOT NULL CHECK (event_code IN ('task.submitted', 'task.reviewed', 'task.returned', 'task.blocked', 'task.unblocked')),
  before_status TEXT NOT NULL CHECK (before_status IN ('pending', 'in_progress', 'submitted', 'reviewed', 'blocked')),
  after_status TEXT NOT NULL CHECK (after_status IN ('pending', 'in_progress', 'submitted', 'reviewed', 'blocked')),
  created_at TEXT NOT NULL
);
CREATE INDEX task_workflow_events_task_created_at_idx ON task_workflow_events(task_id, created_at);

CREATE TABLE task_comments_current (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES annotation_tasks(id) ON DELETE CASCADE,
  annotation_task_page_id TEXT REFERENCES annotation_task_pages(id) ON DELETE SET NULL,
  author_user_id TEXT NOT NULL REFERENCES users(id),
  comment_type TEXT NOT NULL CHECK (comment_type IN ('review', 'return', 'blocked', 'note')),
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
INSERT INTO task_comments_current (id, task_id, annotation_task_page_id, author_user_id, comment_type, body, created_at)
SELECT id, task_id, annotation_task_page_id, author_user_id, comment_type, body, created_at FROM task_comments;

INSERT INTO task_workflow_events (id, task_id, actor_user_id, event_code, before_status, after_status, created_at)
SELECT id, task_id, actor_user_id, operation_code, json_extract(payload_json, '$.beforeStatus'), json_extract(payload_json, '$.afterStatus'), created_at
FROM annotation_operations
WHERE operation_code IN ('task.submitted', 'task.reviewed', 'task.returned', 'task.blocked', 'task.unblocked');

WITH latest_revisions AS (
  SELECT task_pages.document_page_id, revisions.image_width, revisions.image_height
  FROM annotation_revisions AS revisions
  JOIN annotation_task_pages AS task_pages ON task_pages.id = revisions.annotation_task_page_id
  WHERE revisions.revision_number = (
    SELECT MAX(candidate.revision_number) FROM annotation_revisions AS candidate
    WHERE candidate.annotation_task_page_id = revisions.annotation_task_page_id
  )
), dimension_candidates AS (
  SELECT document_page_id, MIN(image_width) AS image_width, MIN(image_height) AS image_height
  FROM latest_revisions GROUP BY document_page_id
  HAVING COUNT(DISTINCT printf('%d:%d', image_width, image_height)) = 1
)
UPDATE document_pages
SET width = COALESCE(width, (SELECT image_width FROM dimension_candidates WHERE dimension_candidates.document_page_id = document_pages.id)),
    height = COALESCE(height, (SELECT image_height FROM dimension_candidates WHERE dimension_candidates.document_page_id = document_pages.id))
WHERE width IS NULL OR height IS NULL;

UPDATE annotation_tasks SET annotation_state_version = 0, last_saved_at = NULL;
UPDATE annotation_task_pages SET last_saved_at = NULL;

DROP TABLE annotation_revision_retention_protections;
DROP TABLE annotation_graph_edge_relation_type_members;
DROP TABLE annotation_graph_edges;
DROP TABLE annotation_graph_group_members;
DROP TABLE annotation_graph_group_type_members;
DROP TABLE annotation_graph_groups;
DROP TABLE annotation_box_categories;
DROP TABLE annotation_boxes;
DROP TABLE task_comments;
DROP TABLE annotation_revisions;
DROP TABLE annotation_operations;

ALTER TABLE annotation_nodes_current RENAME TO annotation_nodes;
ALTER TABLE annotation_box_categories_current RENAME TO annotation_box_categories;
ALTER TABLE annotation_graph_group_type_members_current RENAME TO annotation_graph_group_type_members;
ALTER TABLE annotation_graph_group_members_current RENAME TO annotation_graph_group_members;
ALTER TABLE annotation_relations_current RENAME TO annotation_relations;
ALTER TABLE annotation_relation_type_members_current RENAME TO annotation_relation_type_members;
ALTER TABLE task_comments_current RENAME TO task_comments;

CREATE INDEX annotation_nodes_task_page_idx ON annotation_nodes(annotation_task_page_id, node_order);
CREATE INDEX annotation_box_categories_category_idx ON annotation_box_categories(category_id);
CREATE INDEX task_comments_task_page_idx ON task_comments(task_id, annotation_task_page_id, created_at);

COMMIT;
