BEGIN IMMEDIATE;

CREATE TABLE annotation_graph_type_color_defaults (
  graph_kind TEXT PRIMARY KEY CHECK (graph_kind IN ('relation', 'group')),
  untyped_color_main TEXT NOT NULL,
  unmatched_composite_color_main TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT INTO annotation_graph_type_color_defaults (graph_kind, untyped_color_main, unmatched_composite_color_main, updated_at)
VALUES
  ('relation', '#64748b', '#475569', datetime('now')),
  ('group', '#64748b', '#475569', datetime('now'));

CREATE TABLE annotation_relation_type_composite_colors (
  id TEXT PRIMARY KEY,
  type_key TEXT NOT NULL UNIQUE,
  color_main TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE annotation_relation_type_composite_color_members (
  composite_color_id TEXT NOT NULL REFERENCES annotation_relation_type_composite_colors(id) ON DELETE CASCADE,
  relation_type_id TEXT NOT NULL REFERENCES annotation_relation_types(id) ON DELETE CASCADE,
  member_order INTEGER NOT NULL,
  PRIMARY KEY (composite_color_id, relation_type_id),
  UNIQUE (composite_color_id, member_order)
);

CREATE TABLE annotation_group_type_composite_colors (
  id TEXT PRIMARY KEY,
  type_key TEXT NOT NULL UNIQUE,
  color_main TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE annotation_group_type_composite_color_members (
  composite_color_id TEXT NOT NULL REFERENCES annotation_group_type_composite_colors(id) ON DELETE CASCADE,
  group_type_id TEXT NOT NULL REFERENCES annotation_group_types(id) ON DELETE CASCADE,
  member_order INTEGER NOT NULL,
  PRIMARY KEY (composite_color_id, group_type_id),
  UNIQUE (composite_color_id, member_order)
);

ALTER TABLE annotation_graph_groups RENAME TO annotation_graph_groups_legacy;

CREATE TABLE annotation_graph_groups (
  annotation_revision_id TEXT NOT NULL REFERENCES annotation_revisions(id) ON DELETE CASCADE,
  group_id TEXT NOT NULL,
  group_order INTEGER NOT NULL,
  PRIMARY KEY (annotation_revision_id, group_id)
);

CREATE TABLE annotation_graph_group_type_members (
  annotation_revision_id TEXT NOT NULL,
  group_id TEXT NOT NULL,
  group_type_id TEXT NOT NULL REFERENCES annotation_group_types(id),
  member_order INTEGER NOT NULL,
  PRIMARY KEY (annotation_revision_id, group_id, group_type_id),
  FOREIGN KEY (annotation_revision_id, group_id)
    REFERENCES annotation_graph_groups(annotation_revision_id, group_id) ON DELETE CASCADE,
  UNIQUE (annotation_revision_id, group_id, member_order)
);

INSERT INTO annotation_graph_groups (annotation_revision_id, group_id, group_order)
SELECT annotation_revision_id, group_id, group_order
FROM annotation_graph_groups_legacy;

INSERT INTO annotation_graph_group_type_members (annotation_revision_id, group_id, group_type_id, member_order)
SELECT annotation_revision_id, group_id, group_type_id, 0
FROM annotation_graph_groups_legacy;

ALTER TABLE annotation_graph_group_members RENAME TO annotation_graph_group_members_legacy;

CREATE TABLE annotation_graph_group_members (
  member_id TEXT NOT NULL,
  annotation_revision_id TEXT NOT NULL,
  group_id TEXT NOT NULL,
  member_type TEXT NOT NULL CHECK (member_type IN ('box', 'group')),
  member_box_id TEXT,
  member_group_id TEXT,
  member_order INTEGER NOT NULL,
  PRIMARY KEY (annotation_revision_id, member_id),
  FOREIGN KEY (annotation_revision_id, group_id)
    REFERENCES annotation_graph_groups(annotation_revision_id, group_id) ON DELETE CASCADE,
  FOREIGN KEY (annotation_revision_id, member_box_id)
    REFERENCES annotation_boxes(annotation_revision_id, box_id) ON DELETE CASCADE,
  FOREIGN KEY (annotation_revision_id, member_group_id)
    REFERENCES annotation_graph_groups(annotation_revision_id, group_id) ON DELETE CASCADE,
  UNIQUE (annotation_revision_id, group_id, member_order),
  CHECK (
    (member_type = 'box' AND member_box_id IS NOT NULL AND member_group_id IS NULL)
    OR
    (member_type = 'group' AND member_box_id IS NULL AND member_group_id IS NOT NULL)
  )
);

INSERT INTO annotation_graph_group_members
SELECT *
FROM annotation_graph_group_members_legacy;

ALTER TABLE annotation_graph_edges RENAME TO annotation_graph_edges_legacy;

CREATE TABLE annotation_graph_edges (
  annotation_revision_id TEXT NOT NULL REFERENCES annotation_revisions(id) ON DELETE CASCADE,
  edge_id TEXT NOT NULL,
  source_node_type TEXT NOT NULL CHECK (source_node_type IN ('box', 'group')),
  source_node_id TEXT NOT NULL,
  source_box_id TEXT,
  source_group_id TEXT,
  target_node_type TEXT NOT NULL CHECK (target_node_type IN ('box', 'group')),
  target_node_id TEXT NOT NULL,
  target_box_id TEXT,
  target_group_id TEXT,
  relation_type_key TEXT NOT NULL DEFAULT '',
  edge_order INTEGER NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  PRIMARY KEY (annotation_revision_id, edge_id),
  FOREIGN KEY (annotation_revision_id, source_box_id)
    REFERENCES annotation_boxes(annotation_revision_id, box_id) ON DELETE CASCADE,
  FOREIGN KEY (annotation_revision_id, source_group_id)
    REFERENCES annotation_graph_groups(annotation_revision_id, group_id) ON DELETE CASCADE,
  FOREIGN KEY (annotation_revision_id, target_box_id)
    REFERENCES annotation_boxes(annotation_revision_id, box_id) ON DELETE CASCADE,
  FOREIGN KEY (annotation_revision_id, target_group_id)
    REFERENCES annotation_graph_groups(annotation_revision_id, group_id) ON DELETE CASCADE,
  UNIQUE (annotation_revision_id, source_node_type, source_node_id, target_node_type, target_node_id, relation_type_key),
  CHECK (
    (source_node_type = 'box' AND source_box_id = source_node_id AND source_group_id IS NULL)
    OR
    (source_node_type = 'group' AND source_box_id IS NULL AND source_group_id = source_node_id)
  ),
  CHECK (
    (target_node_type = 'box' AND target_box_id = target_node_id AND target_group_id IS NULL)
    OR
    (target_node_type = 'group' AND target_box_id IS NULL AND target_group_id = target_node_id)
  ),
  CHECK (source_node_type <> target_node_type OR source_node_id <> target_node_id)
);

CREATE TABLE annotation_graph_edge_relation_type_members (
  annotation_revision_id TEXT NOT NULL,
  edge_id TEXT NOT NULL,
  relation_type_id TEXT NOT NULL REFERENCES annotation_relation_types(id),
  member_order INTEGER NOT NULL,
  PRIMARY KEY (annotation_revision_id, edge_id, relation_type_id),
  FOREIGN KEY (annotation_revision_id, edge_id)
    REFERENCES annotation_graph_edges(annotation_revision_id, edge_id) ON DELETE CASCADE,
  UNIQUE (annotation_revision_id, edge_id, member_order)
);

INSERT INTO annotation_graph_edges (
  annotation_revision_id,
  edge_id,
  source_node_type,
  source_node_id,
  source_box_id,
  source_group_id,
  target_node_type,
  target_node_id,
  target_box_id,
  target_group_id,
  relation_type_key,
  edge_order,
  payload_json
)
SELECT
  annotation_revision_id,
  edge_id,
  source_node_type,
  source_node_id,
  source_box_id,
  source_group_id,
  target_node_type,
  target_node_id,
  target_box_id,
  target_group_id,
  relation_type_id,
  edge_order,
  payload_json
FROM annotation_graph_edges_legacy;

INSERT INTO annotation_graph_edge_relation_type_members (annotation_revision_id, edge_id, relation_type_id, member_order)
SELECT annotation_revision_id, edge_id, relation_type_id, 0
FROM annotation_graph_edges_legacy;

DROP TABLE annotation_graph_edges_legacy;
DROP TABLE annotation_graph_group_members_legacy;
DROP TABLE annotation_graph_groups_legacy;

COMMIT;
