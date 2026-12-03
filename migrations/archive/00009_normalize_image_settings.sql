-- 画像参照の旧設定を一度更新し、実行時の互換分岐を不要にする。
UPDATE app_settings SET value = '/media/documents' WHERE key = 'image_base_url' AND RTRIM(value, '/') IN ('', '/datasets/images');
DELETE FROM app_settings WHERE key = 'annotation_import_base_url';
