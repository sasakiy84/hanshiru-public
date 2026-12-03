-- 候補入力をbox_jsonに統一し、旧候補本文の保存先と形式列を廃止する。
DROP TABLE annotation_import_snapshots;
ALTER TABLE annotation_import_sources DROP COLUMN parser_type;
