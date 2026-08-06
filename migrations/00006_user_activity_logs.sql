-- ログイン済み利用者の主要mutationとpage遷移を、annotation履歴とは独立した軽量ログとして保存する。
CREATE TABLE user_activity_logs (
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

CREATE INDEX user_activity_logs_created_at_idx
  ON user_activity_logs(created_at DESC, id DESC);
CREATE INDEX user_activity_logs_event_created_at_idx
  ON user_activity_logs(event_code, created_at DESC, id DESC);
CREATE INDEX user_activity_logs_actor_created_at_idx
  ON user_activity_logs(actor_user_id, created_at DESC, id DESC);
