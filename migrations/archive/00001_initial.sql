BEGIN IMMEDIATE;

-- schema_migrations は、適用済み migration と checksum を検証するための管理 table である。
CREATE TABLE schema_migrations (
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

-- users は、簡易ログインと admin / annotator の権限制御に使う利用者 table である。
CREATE TABLE users (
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

-- sessions は、cookie に保存した token の hash と有効期限を持つログイン状態である。
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  -- cookie token の SHA-256 hash。漏洩時に token 原文を DB から復元させない。
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- app_settings は、metadata や画像など運用環境ごとに変わる base URL を保存する。
CREATE TABLE app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_by_user_id TEXT NOT NULL REFERENCES users(id),
  updated_at TEXT NOT NULL
);

-- documents は、文書単位の一覧表示と task 割り当ての対象を表す。
CREATE TABLE documents (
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

-- document_pages は、画像ファイルとページ順を持つ物理ページである。
CREATE TABLE document_pages (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id),
  file_name TEXT NOT NULL,
  page_order INTEGER NOT NULL,
  -- import payload や画像ロード後に得た実寸。未 import では null を許可する。
  width INTEGER,
  height INTEGER,
  UNIQUE (document_id, file_name)
);

-- annotation_tasks は、1 人の担当者が 1 文書の複数ページを作業する単位である。
CREATE TABLE annotation_tasks (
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
  updated_at TEXT NOT NULL,
  CHECK (
    (workflow_status = 'blocked' AND blocked_from_status IS NOT NULL)
    OR (workflow_status <> 'blocked' AND blocked_from_status IS NULL)
  )
);

-- annotation_task_pages は、task に割り当てられた作業ページで、revision の親になる。
CREATE TABLE annotation_task_pages (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES annotation_tasks(id),
  document_page_id TEXT NOT NULL REFERENCES document_pages(id),
  task_page_order INTEGER NOT NULL,
  -- 未保存ページの検出と一覧表示に使う最終保存時刻。
  last_saved_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (task_id, document_page_id)
);

-- annotation_revisions は、task page ごとの保存 checkpoint である。
CREATE TABLE annotation_revisions (
  id TEXT PRIMARY KEY,
  annotation_task_page_id TEXT NOT NULL REFERENCES annotation_task_pages(id),
  revision_number INTEGER NOT NULL,
  -- task 単位 operation timeline のどこまでを反映した checkpoint かを示す。
  operation_sequence_to INTEGER NOT NULL,
  saved_by_user_id TEXT NOT NULL REFERENCES users(id),
  image_width INTEGER NOT NULL,
  image_height INTEGER NOT NULL,
  -- relations は初期実装では保持せず、矩形 snapshot だけを正規化した payload。
  payload_json TEXT NOT NULL,
  saved_at TEXT NOT NULL,
  UNIQUE (annotation_task_page_id, revision_number)
);

-- annotation_boxes は、ある revision に属する矩形 snapshot の正本である。
CREATE TABLE annotation_boxes (
  annotation_revision_id TEXT NOT NULL REFERENCES annotation_revisions(id) ON DELETE CASCADE,
  -- revision をまたいで同じ矩形を追跡する logical ID。
  box_id TEXT NOT NULL,
  x1_normalized REAL NOT NULL CHECK (x1_normalized >= 0 AND x1_normalized <= 1),
  y1_normalized REAL NOT NULL CHECK (y1_normalized >= 0 AND y1_normalized <= 1),
  x2_normalized REAL NOT NULL CHECK (x2_normalized >= 0 AND x2_normalized <= 1),
  y2_normalized REAL NOT NULL CHECK (y2_normalized >= 0 AND y2_normalized <= 1),
  confidence REAL NOT NULL,
  text TEXT,
  box_order INTEGER NOT NULL,
  PRIMARY KEY (annotation_revision_id, box_id),
  CHECK (x1_normalized <= x2_normalized),
  CHECK (y1_normalized <= y2_normalized)
);

-- annotation_categories は、矩形に付与できる分類語彙と表示メタデータを管理する。
CREATE TABLE annotation_categories (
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

-- annotation_category_aliases は、一括適用する複数カテゴリの名前付き組み合わせである。
CREATE TABLE annotation_category_aliases (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description_markdown TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL,
  is_selectable INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- annotation_category_alias_members は、alias を適用したときに展開するカテゴリ順を持つ。
CREATE TABLE annotation_category_alias_members (
  alias_id TEXT NOT NULL REFERENCES annotation_category_aliases(id),
  category_id TEXT NOT NULL REFERENCES annotation_categories(id),
  member_order INTEGER NOT NULL,
  PRIMARY KEY (alias_id, category_id)
);

-- annotation_box_categories は、revision 内の矩形とカテゴリの多対多 snapshot である。
CREATE TABLE annotation_box_categories (
  annotation_revision_id TEXT NOT NULL,
  box_id TEXT NOT NULL,
  category_id TEXT NOT NULL REFERENCES annotation_categories(id),
  category_order INTEGER NOT NULL,
  PRIMARY KEY (annotation_revision_id, box_id, category_id),
  FOREIGN KEY (annotation_revision_id, box_id)
    REFERENCES annotation_boxes(annotation_revision_id, box_id) ON DELETE CASCADE
);

-- annotation_import_sources は、admin が名前を付けた外部 annotation JSON のロード元である。
CREATE TABLE annotation_import_sources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  parser_type TEXT NOT NULL CHECK (parser_type IN ('azure_layout', 'box_json', 'saved_payload')),
  description TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- annotation_import_snapshots は、import source と page ごとの正規化済み最新 import 結果である。
CREATE TABLE annotation_import_snapshots (
  id TEXT PRIMARY KEY,
  import_source_id TEXT NOT NULL REFERENCES annotation_import_sources(id),
  document_page_id TEXT NOT NULL REFERENCES document_pages(id),
  source_file_path TEXT NOT NULL,
  source_hash TEXT NOT NULL,
  -- raw JSON ではなく AnnotationImportSnapshotPayload を保存する。
  payload_json TEXT NOT NULL,
  parser_type TEXT NOT NULL CHECK (parser_type IN ('azure_layout', 'box_json', 'saved_payload')),
  imported_by_user_id TEXT NOT NULL REFERENCES users(id),
  imported_at TEXT NOT NULL,
  UNIQUE (import_source_id, document_page_id)
);

-- annotation_operations は、task 単位の操作履歴の本体である。
CREATE TABLE annotation_operations (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES annotation_tasks(id),
  annotation_task_page_id TEXT REFERENCES annotation_task_pages(id),
  operation_sequence INTEGER NOT NULL,
  actor_user_id TEXT NOT NULL REFERENCES users(id),
  operation_code TEXT NOT NULL,
  -- operation_code ごとに schemaVersion を含む型付き JSON を保存する。
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (task_id, operation_sequence)
);

-- annotation_revision_retention_protections は、cleanup で削除してはいけない revision を示す。
CREATE TABLE annotation_revision_retention_protections (
  id TEXT PRIMARY KEY,
  annotation_revision_id TEXT NOT NULL REFERENCES annotation_revisions(id) ON DELETE CASCADE,
  protection_type TEXT NOT NULL CHECK (protection_type IN ('submitted', 'reviewed', 'rejected', 'commented')),
  protected_by_user_id TEXT NOT NULL REFERENCES users(id),
  protected_at TEXT NOT NULL,
  UNIQUE (annotation_revision_id, protection_type)
);

-- task_comments は、レビュー、差し戻し、blocked 理由を task と任意の revision に紐づける。
CREATE TABLE task_comments (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES annotation_tasks(id),
  annotation_task_page_id TEXT REFERENCES annotation_task_pages(id),
  annotation_revision_id TEXT REFERENCES annotation_revisions(id),
  author_user_id TEXT NOT NULL REFERENCES users(id),
  comment_type TEXT NOT NULL CHECK (comment_type IN ('review', 'return', 'blocked', 'note')),
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX annotation_tasks_assignee_workflow_idx ON annotation_tasks (assignee_user_id, workflow_status);
CREATE INDEX annotation_tasks_document_workflow_idx ON annotation_tasks (document_id, workflow_status);
CREATE INDEX annotation_task_pages_task_idx ON annotation_task_pages (task_id, task_page_order);
CREATE INDEX annotation_task_pages_page_idx ON annotation_task_pages (document_page_id);
CREATE INDEX annotation_revisions_task_page_saved_at_idx ON annotation_revisions (annotation_task_page_id, saved_at);
CREATE INDEX annotation_boxes_revision_idx ON annotation_boxes (annotation_revision_id);
CREATE INDEX annotation_box_categories_category_idx ON annotation_box_categories (category_id);
CREATE INDEX annotation_import_snapshots_page_source_idx ON annotation_import_snapshots (document_page_id, import_source_id);
CREATE INDEX annotation_operations_task_created_at_idx ON annotation_operations (task_id, created_at);
CREATE INDEX annotation_operations_task_sequence_idx ON annotation_operations (task_id, operation_sequence);
CREATE INDEX annotation_operations_task_page_sequence_idx ON annotation_operations (annotation_task_page_id, operation_sequence);
CREATE INDEX annotation_revision_retention_protections_revision_idx
  ON annotation_revision_retention_protections (annotation_revision_id);
CREATE INDEX task_comments_revision_idx ON task_comments (annotation_revision_id);

COMMIT;
