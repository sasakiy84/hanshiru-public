-- 候補の本体は共有JSONから読む。既存snapshotは退避・書き出しのため保持する。
ALTER TABLE annotation_import_sources ADD COLUMN directory_path TEXT NOT NULL DEFAULT '';
