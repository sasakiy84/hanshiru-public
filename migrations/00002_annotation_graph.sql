BEGIN IMMEDIATE;

-- annotation_relation_types は、revision 内 edge に付ける分類語彙である。
CREATE TABLE annotation_relation_types (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description_markdown TEXT NOT NULL DEFAULT '',
  color_main TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  is_selectable INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- annotation_group_types は、revision 内 group に付ける分類語彙である。
CREATE TABLE annotation_group_types (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description_markdown TEXT NOT NULL DEFAULT '',
  color_main TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  is_selectable INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- annotation_graph_groups は、ある revision に属する group snapshot の正本である。
CREATE TABLE annotation_graph_groups (
  annotation_revision_id TEXT NOT NULL REFERENCES annotation_revisions(id) ON DELETE CASCADE,
  group_id TEXT NOT NULL,
  group_type_id TEXT NOT NULL REFERENCES annotation_group_types(id),
  label TEXT NOT NULL DEFAULT '',
  group_order INTEGER NOT NULL,
  PRIMARY KEY (annotation_revision_id, group_id)
);

-- annotation_graph_group_members は、group が囲む box / group の順序付き member である。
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

-- annotation_graph_edges は、同じ revision 内の box / group node 間の関連である。
CREATE TABLE annotation_graph_edges (
  annotation_revision_id TEXT NOT NULL REFERENCES annotation_revisions(id) ON DELETE CASCADE,
  edge_id TEXT NOT NULL,
  relation_type_id TEXT NOT NULL REFERENCES annotation_relation_types(id),
  source_node_type TEXT NOT NULL CHECK (source_node_type IN ('box', 'group')),
  source_node_id TEXT NOT NULL,
  source_box_id TEXT,
  source_group_id TEXT,
  target_node_type TEXT NOT NULL CHECK (target_node_type IN ('box', 'group')),
  target_node_id TEXT NOT NULL,
  target_box_id TEXT,
  target_group_id TEXT,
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
  UNIQUE (annotation_revision_id, source_node_type, source_node_id, target_node_type, target_node_id, relation_type_id),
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

COMMIT;
