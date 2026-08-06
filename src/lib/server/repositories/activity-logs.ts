import { error } from "@sveltejs/kit";
import type { Database } from "bun:sqlite";
import { getDatabase } from "$lib/server/db";
import { isActivityEventCode } from "$lib/server/activity-events";
import type { ActivityEventCode, CurrentUser, UserActivityLogRecord } from "$lib/types/domain";

export const activityLogPageSize = 50;

export type RecordActivityLogInput = {
  eventCode: ActivityEventCode;
  httpMethod: "POST" | "PUT" | "PATCH" | "DELETE" | null;
  routeId: string | null;
  path: string;
  sourcePath: string | null;
  taskId?: string | null;
  taskPageId?: string | null;
  createdAt?: string;
};

export type ActivityLogFilters = {
  actorUserId: string | null;
  eventCodes: string[];
  fromInclusive: string | null;
  toExclusive: string | null;
  page: number;
};

export type ActivityLogActorOption = {
  id: string;
  loginId: string;
  displayName: string;
};

export type ActivityLogPage = {
  records: UserActivityLogRecord[];
  totalCount: number;
  page: number;
  pageCount: number;
};

type ActivityLogRow = {
  id: string;
  actor_user_id: string;
  actor_login_id: string;
  actor_display_name: string;
  event_code: string;
  http_method: "POST" | "PUT" | "PATCH" | "DELETE" | null;
  route_id: string | null;
  path: string;
  source_path: string | null;
  task_id: string | null;
  annotation_task_page_id: string | null;
  created_at: string;
};

export function recordActivityLog(user: CurrentUser, input: RecordActivityLogInput, db: Database = getDatabase()): void {
  if (!isValidActivityPath(input.path) || (input.sourcePath !== null && !isValidActivityPath(input.sourcePath))) {
    throw error(400, { message: "Activity path is invalid." });
  }
  if (input.routeId !== null && (input.routeId.length < 1 || input.routeId.length > 255)) {
    throw error(400, { message: "Activity route is invalid." });
  }
  db.query(
    `INSERT INTO user_activity_logs
       (id, actor_user_id, event_code, http_method, route_id, path, source_path, task_id, annotation_task_page_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    user.id,
    input.eventCode,
    input.httpMethod,
    input.routeId,
    input.path,
    input.sourcePath,
    input.taskId ?? null,
    input.taskPageId ?? null,
    input.createdAt ?? new Date().toISOString()
  );
}

export function listActivityLogs(filters: ActivityLogFilters, user: CurrentUser, db: Database = getDatabase()): ActivityLogPage {
  assertAdmin(user);
  const { whereSql, parameters } = buildFilterSql(filters);
  const totalCount = db.query<{ count: number }, Array<string | number>>(`SELECT COUNT(*) AS count FROM user_activity_logs ${whereSql}`).get(...parameters)?.count ?? 0;
  const pageCount = Math.max(1, Math.ceil(totalCount / activityLogPageSize));
  const page = Math.min(Math.max(1, Number.isSafeInteger(filters.page) ? filters.page : 1), pageCount);
  const offset = (page - 1) * activityLogPageSize;
  const rows = db.query<ActivityLogRow, Array<string | number>>(
    `SELECT user_activity_logs.id,
       user_activity_logs.actor_user_id,
       users.login_id AS actor_login_id,
       users.display_name AS actor_display_name,
       user_activity_logs.event_code,
       user_activity_logs.http_method,
       user_activity_logs.route_id,
       user_activity_logs.path,
       user_activity_logs.source_path,
       user_activity_logs.task_id,
       user_activity_logs.annotation_task_page_id,
       user_activity_logs.created_at
     FROM user_activity_logs
     JOIN users ON users.id = user_activity_logs.actor_user_id
     ${whereSql}
     ORDER BY user_activity_logs.created_at DESC, user_activity_logs.id DESC
     LIMIT ? OFFSET ?`
  ).all(...parameters, activityLogPageSize, offset);
  return { records: rows.map(toActivityLogRecord), totalCount, page, pageCount };
}

export function listActivityLogEventCodes(user: CurrentUser, db: Database = getDatabase()): ActivityEventCode[] {
  assertAdmin(user);
  const rows = db.query<{ event_code: string }, []>("SELECT DISTINCT event_code FROM user_activity_logs ORDER BY event_code").all();
  return rows.map(({ event_code }) => {
    if (!isActivityEventCode(event_code)) throw error(500, { message: "Stored activity event code is invalid." });
    return event_code;
  });
}

export function listActivityLogActors(user: CurrentUser, db: Database = getDatabase()): ActivityLogActorOption[] {
  assertAdmin(user);
  const rows = db.query<{ id: string; login_id: string; display_name: string }, []>(
    `SELECT users.id, users.login_id, users.display_name
     FROM users
     JOIN user_activity_logs ON user_activity_logs.actor_user_id = users.id
     GROUP BY users.id, users.login_id, users.display_name
     ORDER BY users.display_name, users.login_id, users.id`
  ).all();
  return rows.map((row) => ({ id: row.id, loginId: row.login_id, displayName: row.display_name }));
}

export function isValidActivityPath(value: string): boolean {
  return value.length >= 1
    && value.length <= 2048
    && value.startsWith("/")
    && !value.startsWith("//")
    && !value.includes("?")
    && !value.includes("#")
    && !/[\u0000-\u001f\u007f]/.test(value);
}

function assertAdmin(user: CurrentUser): void {
  if (user.role !== "admin") throw error(403, { message: "Only admin can list activity logs." });
}

function buildFilterSql(filters: ActivityLogFilters): { whereSql: string; parameters: string[] } {
  const where: string[] = [];
  const parameters: string[] = [];
  if (filters.actorUserId !== null) {
    where.push("user_activity_logs.actor_user_id = ?");
    parameters.push(filters.actorUserId);
  }
  if (filters.eventCodes.length > 0) {
    where.push(`user_activity_logs.event_code IN (${filters.eventCodes.map(() => "?").join(", ")})`);
    parameters.push(...filters.eventCodes);
  }
  if (filters.fromInclusive !== null) {
    where.push("user_activity_logs.created_at >= ?");
    parameters.push(filters.fromInclusive);
  }
  if (filters.toExclusive !== null) {
    where.push("user_activity_logs.created_at < ?");
    parameters.push(filters.toExclusive);
  }
  return { whereSql: where.length === 0 ? "" : `WHERE ${where.join(" AND ")}`, parameters };
}

function toActivityLogRecord(row: ActivityLogRow): UserActivityLogRecord {
  if (!isActivityEventCode(row.event_code)) throw error(500, { message: "Stored activity event code is invalid." });
  return {
    id: row.id,
    actorUserId: row.actor_user_id,
    actorLoginId: row.actor_login_id,
    actorDisplayName: row.actor_display_name,
    eventCode: row.event_code,
    httpMethod: row.http_method,
    routeId: row.route_id,
    path: row.path,
    sourcePath: row.source_path,
    taskId: row.task_id,
    taskPageId: row.annotation_task_page_id,
    createdAt: row.created_at
  };
}
