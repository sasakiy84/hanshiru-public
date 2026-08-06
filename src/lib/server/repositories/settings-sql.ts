// app_settings の SQLite 保存形式だけを扱う。認可と時刻生成は呼び出し側が担う。
import type { Database } from "bun:sqlite";

export type SettingRowUpsert = {
  key: string;
  value: string;
  updatedByUserId: string;
  updatedAt: string;
};

export function upsertSettingRow(db: Database, input: SettingRowUpsert): void {
  db.query(
    `INSERT INTO app_settings (key, value, updated_by_user_id, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       value = excluded.value,
       updated_by_user_id = excluded.updated_by_user_id,
       updated_at = excluded.updated_at`,
  ).run(input.key, input.value, input.updatedByUserId, input.updatedAt);
}
