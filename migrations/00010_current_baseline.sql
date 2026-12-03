-- 最新構成から新規DBを作り、schema 8以降のDBを保持して基準schemaへ更新する。
BEGIN IMMEDIATE;

CREATE TABLE IF NOT EXISTS "annotation_box_categories" (
  annotation_task_page_id TEXT NOT NULL,
  node_type TEXT NOT NULL DEFAULT 'box' CHECK (node_type = 'box'),
  node_id TEXT NOT NULL,
  category_id TEXT NOT NULL REFERENCES annotation_categories(id),
  member_order INTEGER NOT NULL CHECK (member_order >= 0),
  PRIMARY KEY (annotation_task_page_id, node_id, category_id),
  UNIQUE (annotation_task_page_id, node_id, member_order),
  FOREIGN KEY (annotation_task_page_id, node_type, node_id)
    REFERENCES "annotation_nodes"(annotation_task_page_id, node_type, node_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS annotation_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  color_main TEXT NOT NULL,
  color_background TEXT NOT NULL,
  color_text TEXT NOT NULL,
  description_markdown TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL,
  -- 既存データ表示用の未知カテゴリを選択肢から外すための flag。
  is_selectable INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS annotation_category_alias_members (
  alias_id TEXT NOT NULL REFERENCES annotation_category_aliases(id),
  category_id TEXT NOT NULL REFERENCES annotation_categories(id),
  member_order INTEGER NOT NULL,
  PRIMARY KEY (alias_id, category_id)
);

CREATE TABLE IF NOT EXISTS annotation_category_aliases (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description_markdown TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL,
  is_selectable INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS "annotation_graph_group_members" (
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
    REFERENCES "annotation_nodes"(annotation_task_page_id, node_type, node_id) ON DELETE CASCADE,
  FOREIGN KEY (annotation_task_page_id, member_node_type, member_node_id)
    REFERENCES "annotation_nodes"(annotation_task_page_id, node_type, node_id) ON DELETE CASCADE,
  CHECK (group_node_type <> member_node_type OR group_node_id <> member_node_id)
);

CREATE TABLE IF NOT EXISTS "annotation_graph_group_type_members" (
  annotation_task_page_id TEXT NOT NULL,
  node_type TEXT NOT NULL DEFAULT 'group' CHECK (node_type = 'group'),
  node_id TEXT NOT NULL,
  group_type_id TEXT NOT NULL REFERENCES annotation_group_types(id),
  member_order INTEGER NOT NULL CHECK (member_order >= 0),
  PRIMARY KEY (annotation_task_page_id, node_id, group_type_id),
  UNIQUE (annotation_task_page_id, node_id, member_order),
  FOREIGN KEY (annotation_task_page_id, node_type, node_id)
    REFERENCES "annotation_nodes"(annotation_task_page_id, node_type, node_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS annotation_graph_type_color_defaults (
  graph_kind TEXT PRIMARY KEY CHECK (graph_kind IN ('relation', 'group')),
  untyped_color_main TEXT NOT NULL,
  unmatched_composite_color_main TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS annotation_group_type_composite_color_members (
  composite_color_id TEXT NOT NULL REFERENCES annotation_group_type_composite_colors(id) ON DELETE CASCADE,
  group_type_id TEXT NOT NULL REFERENCES annotation_group_types(id) ON DELETE CASCADE,
  member_order INTEGER NOT NULL,
  PRIMARY KEY (composite_color_id, group_type_id),
  UNIQUE (composite_color_id, member_order)
);

CREATE TABLE IF NOT EXISTS annotation_group_type_composite_colors (
  id TEXT PRIMARY KEY,
  type_key TEXT NOT NULL UNIQUE,
  color_main TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS annotation_group_types (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description_markdown TEXT NOT NULL DEFAULT '',
  color_main TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  is_selectable INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS annotation_import_sources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
, directory_path TEXT NOT NULL DEFAULT '');

CREATE TABLE IF NOT EXISTS "annotation_nodes" (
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

CREATE TABLE IF NOT EXISTS annotation_relation_type_composite_color_members (
  composite_color_id TEXT NOT NULL REFERENCES annotation_relation_type_composite_colors(id) ON DELETE CASCADE,
  relation_type_id TEXT NOT NULL REFERENCES annotation_relation_types(id) ON DELETE CASCADE,
  member_order INTEGER NOT NULL,
  PRIMARY KEY (composite_color_id, relation_type_id),
  UNIQUE (composite_color_id, member_order)
);

CREATE TABLE IF NOT EXISTS annotation_relation_type_composite_colors (
  id TEXT PRIMARY KEY,
  type_key TEXT NOT NULL UNIQUE,
  color_main TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS "annotation_relation_type_members" (
  task_id TEXT NOT NULL,
  relation_id TEXT NOT NULL,
  relation_type_id TEXT NOT NULL REFERENCES annotation_relation_types(id),
  member_order INTEGER NOT NULL CHECK (member_order >= 0),
  PRIMARY KEY (task_id, relation_id, relation_type_id),
  UNIQUE (task_id, relation_id, member_order),
  FOREIGN KEY (task_id, relation_id) REFERENCES "annotation_relations"(task_id, relation_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS annotation_relation_types (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description_markdown TEXT NOT NULL DEFAULT '',
  color_main TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  is_selectable INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS "annotation_relations" (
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
    REFERENCES "annotation_nodes"(annotation_task_page_id, node_type, node_id) ON DELETE CASCADE,
  FOREIGN KEY (target_task_page_id, target_node_type, target_node_id)
    REFERENCES "annotation_nodes"(annotation_task_page_id, node_type, node_id) ON DELETE CASCADE,
  CHECK (source_task_page_id <> target_task_page_id OR source_node_type <> target_node_type OR source_node_id <> target_node_id)
);

CREATE TABLE IF NOT EXISTS annotation_task_pages (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES annotation_tasks(id),
  document_page_id TEXT NOT NULL REFERENCES document_pages(id),
  task_page_order INTEGER NOT NULL,
  -- 未保存ページの検出と一覧表示に使う最終保存時刻。
  last_saved_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (task_id, document_page_id)
);

CREATE TABLE IF NOT EXISTS annotation_tasks (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id),
  assignee_user_id TEXT NOT NULL REFERENCES users(id),
  workflow_status TEXT NOT NULL CHECK (workflow_status IN ('pending', 'in_progress', 'submitted', 'reviewed', 'blocked')),
  -- blocked 解除時に戻す元状態。blocked のときだけ値を持つ。
  blocked_from_status TEXT CHECK (blocked_from_status IN ('pending', 'in_progress')),
  due_at TEXT,
  note TEXT NOT NULL DEFAULT '',
  last_saved_at TEXT,
  submitted_at TEXT,
  reviewed_at TEXT,
  reviewed_by_user_id TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL, annotation_state_version INTEGER NOT NULL DEFAULT 0 CHECK (annotation_state_version >= 0),
  CHECK (
    (workflow_status = 'blocked' AND blocked_from_status IS NOT NULL)
    OR (workflow_status <> 'blocked' AND blocked_from_status IS NULL)
  )
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_by_user_id TEXT NOT NULL REFERENCES users(id),
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS document_pages (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id),
  file_name TEXT NOT NULL,
  page_order INTEGER NOT NULL,
  -- import payload や画像ロード後に得た実寸。未 import では null を許可する。
  width INTEGER,
  height INTEGER,
  UNIQUE (document_id, file_name)
);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  folder_name TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  creator TEXT NOT NULL DEFAULT '',
  repository TEXT NOT NULL DEFAULT '',
  collection_name TEXT NOT NULL DEFAULT '',
  document_type TEXT NOT NULL DEFAULT '',
  thumbnail_file_name TEXT NOT NULL,
  page_count INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS schema_migrations (
  -- migration file 名の 5 桁連番と一致する version。
  version INTEGER PRIMARY KEY,
  -- migration file 名から抽出した説明用 name。
  name TEXT NOT NULL,
  -- migration file の内容から計算した改変検知用 checksum。
  checksum TEXT NOT NULL,
  -- runner が適用を完了した UTC 時刻。
  applied_at TEXT NOT NULL,
  -- SQL を再実行せず checksum だけを受け入れた時刻。
  checksum_updated_at TEXT,
  -- checksum だけを更新した理由。適用済み migration の例外変更を監査する。
  checksum_update_reason TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  -- cookie token の SHA-256 hash。漏洩時に token 原文を DB から復元させない。
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS "task_comments" (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES annotation_tasks(id) ON DELETE CASCADE,
  annotation_task_page_id TEXT REFERENCES annotation_task_pages(id) ON DELETE SET NULL,
  author_user_id TEXT NOT NULL REFERENCES users(id),
  comment_type TEXT NOT NULL CHECK (comment_type IN ('review', 'return', 'blocked', 'note')),
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS task_workflow_events (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES annotation_tasks(id) ON DELETE CASCADE,
  actor_user_id TEXT NOT NULL REFERENCES users(id),
  event_code TEXT NOT NULL CHECK (event_code IN ('task.submitted', 'task.reviewed', 'task.returned', 'task.blocked', 'task.unblocked')),
  before_status TEXT NOT NULL CHECK (before_status IN ('pending', 'in_progress', 'submitted', 'reviewed', 'blocked')),
  after_status TEXT NOT NULL CHECK (after_status IN ('pending', 'in_progress', 'submitted', 'reviewed', 'blocked')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_activity_logs (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT NOT NULL REFERENCES users(id),
  event_code TEXT NOT NULL CHECK (length(event_code) BETWEEN 1 AND 100),
  http_method TEXT CHECK (http_method IN ('POST', 'PUT', 'PATCH', 'DELETE')),
  route_id TEXT CHECK (route_id IS NULL OR length(route_id) BETWEEN 1 AND 255),
  path TEXT NOT NULL CHECK (
    length(path) BETWEEN 1 AND 2048
    AND substr(path, 1, 1) = '/'
    AND substr(path, 1, 2) <> '//'
    AND instr(path, '?') = 0
    AND instr(path, '#') = 0
  ),
  source_path TEXT CHECK (
    source_path IS NULL
    OR (
      length(source_path) BETWEEN 1 AND 2048
      AND substr(source_path, 1, 1) = '/'
      AND substr(source_path, 1, 2) <> '//'
      AND instr(source_path, '?') = 0
      AND instr(source_path, '#') = 0
    )
  ),
  task_id TEXT REFERENCES annotation_tasks(id),
  annotation_task_page_id TEXT REFERENCES annotation_task_pages(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  -- ログインフォームで入力する一意な識別子。
  login_id TEXT NOT NULL UNIQUE,
  -- タスク一覧、コメント、管理画面に表示する名前。
  display_name TEXT NOT NULL,
  -- 管理操作と作業対象の可否を決める権限。
  role TEXT NOT NULL CHECK (role IN ('admin', 'annotator')),
  -- URL query がない通常表示で優先される利用者の表示言語。
  locale TEXT CHECK (locale IN ('ja', 'en')),
  -- node:crypto scrypt の自己記述形式 hash。平文 password は保存しない。
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS annotation_box_categories_category_idx ON annotation_box_categories(category_id);

CREATE INDEX IF NOT EXISTS annotation_nodes_task_page_idx ON annotation_nodes(annotation_task_page_id, node_order);

CREATE INDEX IF NOT EXISTS annotation_relations_source_page_idx ON "annotation_relations"(task_id, source_task_page_id);

CREATE INDEX IF NOT EXISTS annotation_relations_target_page_idx ON "annotation_relations"(task_id, target_task_page_id);

CREATE INDEX IF NOT EXISTS annotation_task_pages_page_idx ON annotation_task_pages (document_page_id);

CREATE UNIQUE INDEX IF NOT EXISTS annotation_task_pages_task_id_id_uq ON annotation_task_pages(task_id, id);

CREATE INDEX IF NOT EXISTS annotation_task_pages_task_idx ON annotation_task_pages (task_id, task_page_order);

CREATE INDEX IF NOT EXISTS annotation_tasks_assignee_workflow_idx ON annotation_tasks (assignee_user_id, workflow_status);

CREATE INDEX IF NOT EXISTS annotation_tasks_document_workflow_idx ON annotation_tasks (document_id, workflow_status);

CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);

CREATE INDEX IF NOT EXISTS task_comments_task_page_idx ON task_comments(task_id, annotation_task_page_id, created_at);

CREATE INDEX IF NOT EXISTS task_workflow_events_task_created_at_idx ON task_workflow_events(task_id, created_at);

CREATE INDEX IF NOT EXISTS user_activity_logs_actor_created_at_idx
  ON user_activity_logs(actor_user_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS user_activity_logs_created_at_idx
  ON user_activity_logs(created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS user_activity_logs_event_created_at_idx
  ON user_activity_logs(event_code, created_at DESC, id DESC);

INSERT OR IGNORE INTO annotation_graph_type_color_defaults (graph_kind, untyped_color_main, unmatched_composite_color_main, updated_at)
VALUES
  ('relation', '#64748b', '#475569', datetime('now')),
  ('group', '#64748b', '#475569', datetime('now'));

UPDATE app_settings SET value = '/media/documents' WHERE key = 'image_base_url' AND RTRIM(value, '/') IN ('', '/datasets/images');
DELETE FROM app_settings WHERE key = 'annotation_import_base_url';

COMMIT;
