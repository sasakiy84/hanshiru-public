import { createCanvas } from "canvas";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { messagesByLocale } from "../src/lib/i18n/messages";
import { resetDatabaseForTest } from "../src/lib/server/db";
import { retrieveTaskEditorState, saveTaskPageState } from "../src/lib/server/repositories/task-state";
import type { AnnotationBox, AnnotationRelation, CurrentUser } from "../src/lib/types/domain";
import { POST } from "../src/routes/api/tasks/[taskId]/pages/[taskPageId]/annotations/+server";

type Options = { boxes: number; groups: number; relations: number; warmup: number; iterations: number };
const options = parseOptions(process.argv.slice(2));
const directory = mkdtempSync(join(tmpdir(), "hanshiru-annotation-benchmark-"));
const previousDatabaseUrl = process.env.DATABASE_URL;
process.env.DATABASE_URL = join(directory, "benchmark.sqlite");
resetDatabaseForTest();
const db = new Database(process.env.DATABASE_URL);
db.run("PRAGMA foreign_keys = ON");

try {
  migrate(db);
  const user = seed(db);
  const localBoxes = buildBoxes("local", options.boxes);
  const remoteBoxes = buildBoxes("remote", Math.max(options.boxes, 1));
  const thirdBoxes = buildBoxes("third", Math.max(options.boxes, 1));
  const remoteState = retrieveTaskEditorState("task", "remote-page", user, db);
  const remoteSaved = saveTaskPageState("task", "remote-page", user, request(remoteState.stateVersion, remoteState.scopeFingerprint, remoteBoxes, [], []), db);
  const thirdState = retrieveTaskEditorState("task", "third-page", user, db);
  const thirdSaved = saveTaskPageState("task", "third-page", user, request(remoteSaved.stateVersion, thirdState.scopeFingerprint, thirdBoxes, [], []), db);
  const remoteWithNonIncident = retrieveTaskEditorState("task", "remote-page", user, db);
  const nonIncident: AnnotationRelation = { relationId: "non-incident", relationTypeIds: ["relation"], source: { taskPageId: "remote-page", nodeType: "box", nodeId: "remote-0" }, target: { taskPageId: "third-page", nodeType: "box", nodeId: "third-0" } };
  const remoteHead = saveTaskPageState("task", "remote-page", user, request(thirdSaved.stateVersion, remoteWithNonIncident.scopeFingerprint, remoteBoxes, [], [nonIncident]), db);
  const groups = buildNestedGroups(options.groups, localBoxes.length);
  const relations = buildRelations(options.relations, localBoxes.length, groups.length, remoteBoxes.length, thirdBoxes.length);
  const localState = retrieveTaskEditorState("task", "local-page", user, db);
  let head = saveTaskPageState("task", "local-page", user, request(remoteHead.stateVersion, localState.scopeFingerprint, localBoxes, groups, relations), db);
  const payloadBytes = new TextEncoder().encode(JSON.stringify(request(head.stateVersion, head.scopeFingerprint, localBoxes, groups, relations))).byteLength;
  if (payloadBytes > 512 * 1024) fail(`payload gate failed: ${payloadBytes} bytes > 524288 bytes`);

  const repositorySamples: number[] = [];
  for (let index = 0; index < options.warmup + options.iterations; index += 1) {
    const boxes = tweakFirstBox(localBoxes, index);
    const previousVersion = head.stateVersion;
    const startedAt = performance.now();
    head = saveTaskPageState("task", "local-page", user, request(head.stateVersion, head.scopeFingerprint, boxes, groups, relations), db);
    const elapsed = performance.now() - startedAt;
    assertMeasuredSave(head, previousVersion, db, `repository iteration ${index}`);
    if (index >= options.warmup) repositorySamples.push(elapsed);
  }

  const routeSamples: number[] = [];
  for (let index = 0; index < options.warmup + options.iterations; index += 1) {
    const payload = request(head.stateVersion, head.scopeFingerprint, tweakFirstBox(localBoxes, index + options.warmup + options.iterations), groups, relations);
    const previousVersion = head.stateVersion;
    const startedAt = performance.now();
    const response = await POST({ request: new Request("http://benchmark.test/api/tasks/task/pages/local-page/annotations", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) }), locals: { currentUser: user, locale: "ja", messages: messagesByLocale.ja }, fetch: globalThis.fetch, params: { taskId: "task", taskPageId: "local-page" } } as Parameters<typeof POST>[0]) as Response;
    const elapsed = performance.now() - startedAt;
    if (!response.ok) fail(`route returned ${response.status}: ${await response.text()}`);
    const body = await response.json() as { unchanged: boolean; stateVersion: number; scopeFingerprint: string };
    if (body.unchanged || body.stateVersion !== previousVersion + 1) fail(`route iteration ${index} did not create exactly one current-state update`);
    head = { ...head, stateVersion: body.stateVersion, scopeFingerprint: body.scopeFingerprint };
    assertDatabaseIntegrity(db, `route iteration ${index}`);
    if (index >= options.warmup) routeSamples.push(elapsed);
  }

  const repositoryP95 = percentile(repositorySamples, 0.95);
  const routeP95 = percentile(routeSamples, 0.95);
  if (repositoryP95 > 50) fail(`repository p95 gate failed: ${repositoryP95.toFixed(2)}ms > 50ms`);
  if (routeP95 > 100) fail(`route p95 gate failed: ${routeP95.toFixed(2)}ms > 100ms`);
  if (!db.query<{ relation_id: string }, []>("SELECT relation_id FROM annotation_relations WHERE relation_id = 'non-incident'").get()) fail("non-incident relation was lost");
  const foreignKeys = db.query<unknown, []>("PRAGMA foreign_key_check").all();
  if (foreignKeys.length !== 0) fail(`foreign key check failed: ${JSON.stringify(foreignKeys)}`);
  console.log(JSON.stringify({ ...options, payloadBytes, repositoryP95Ms: Number(repositoryP95.toFixed(2)), routeP95Ms: Number(routeP95.toFixed(2)), finalStateVersion: head.stateVersion }, null, 2));
} finally {
  db.close();
  resetDatabaseForTest();
  if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = previousDatabaseUrl;
  rmSync(directory, { recursive: true, force: true });
}

function migrate(db: Database): void {
  db.run(readFileSync("migrations/00010_current_baseline.sql", "utf8"));
  db.run(readFileSync("migrations/00011_annotation_source_directories.sql", "utf8"));
  db.query("INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (10, 'current_baseline', 'benchmark', ?)").run(new Date().toISOString());
  db.query("INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (11, 'annotation_source_directories', 'benchmark', ?)").run(new Date().toISOString());
}

function seed(db: Database): CurrentUser {
  const user: CurrentUser = { id: "user", loginId: "user", displayName: "User", role: "annotator", locale: "ja" };
  const now = new Date().toISOString();
  db.query("INSERT INTO users (id, login_id, display_name, role, password_hash, created_at, updated_at) VALUES ('user', 'user', 'User', 'annotator', 'hash', ?, ?)").run(now, now);
  const imageRoot = join(directory, "images");
  mkdirSync(join(imageRoot, "document"), { recursive: true });
  const jpeg = createCanvas(1200, 1600).toBuffer("image/jpeg");
  for (const fileName of ["1.jpg", "2.jpg", "3.jpg"]) writeFileSync(join(imageRoot, "document", fileName), jpeg);
  db.query("INSERT INTO app_settings(key,value,updated_by_user_id,updated_at)VALUES('image_root_directory',?,'user',?)").run(imageRoot, now);
  db.query("INSERT INTO documents (id, folder_name, title, thumbnail_file_name, page_count) VALUES ('document', 'document', 'Document', '1.jpg', 3)").run();
  db.query("INSERT INTO document_pages (id, document_id, file_name, page_order) VALUES ('local', 'document', '1.jpg', 1), ('remote', 'document', '2.jpg', 2), ('third', 'document', '3.jpg', 3)").run();
  db.query("INSERT INTO annotation_tasks (id, document_id, assignee_user_id, workflow_status, created_at, updated_at) VALUES ('task', 'document', 'user', 'pending', ?, ?)").run(now, now);
  db.query("INSERT INTO annotation_task_pages (id, task_id, document_page_id, task_page_order, created_at) VALUES ('local-page', 'task', 'local', 1, ?), ('remote-page', 'task', 'remote', 2, ?), ('third-page', 'task', 'third', 3, ?)").run(now, now, now);
  db.query("INSERT INTO annotation_relation_types (id, name, color_main, sort_order, created_at, updated_at) VALUES ('relation', 'relation', '#000', 1, ?, ?)").run(now, now);
  db.query("INSERT INTO annotation_group_types (id, name, color_main, sort_order, created_at, updated_at) VALUES ('group', 'group', '#000', 1, ?, ?)").run(now, now);
  return user;
}

function buildBoxes(prefix: string, count: number): AnnotationBox[] {
  return Array.from({ length: count }, (_, index) => { const x = (index % 10) / 10; const y = (Math.floor(index / 10) % 10) / 10; return { boxId: `${prefix}-${index}`, xyxyNormalized: [x, y, Math.min(1, x + 0.05), Math.min(1, y + 0.05)], categoryIds: [], confidence: 1, text: null }; });
}

function buildNestedGroups(count: number, localBoxCount: number): Parameters<typeof saveTaskPageState>[3]["groups"] {
  return Array.from({ length: count }, (_, index) => ({
    groupId: `group-${index}`,
    groupTypeIds: ["group"],
    members: index % 4 === 0
      ? [{ memberId: `member-${index}`, memberType: "box" as const, memberBoxId: `local-${index % localBoxCount}`, memberOrder: 0 }]
      : [{ memberId: `member-${index}`, memberType: "group" as const, memberGroupId: `group-${index - 1}`, memberOrder: 0 }]
  }));
}

function buildRelations(count: number, localBoxCount: number, localGroupCount: number, remoteCount: number, thirdCount: number): AnnotationRelation[] {
  const localNodes = [
    ...Array.from({ length: localBoxCount }, (_, index) => ({ taskPageId: "local-page", nodeType: "box" as const, nodeId: `local-${index}` })),
    ...Array.from({ length: localGroupCount }, (_, index) => ({ taskPageId: "local-page", nodeType: "group" as const, nodeId: `group-${index}` }))
  ];
  const remoteNodes = Array.from({ length: Math.max(remoteCount, thirdCount) }, (_, index) => [
    index < remoteCount ? { taskPageId: "remote-page", nodeType: "box" as const, nodeId: `remote-${index}` } : null,
    index < thirdCount ? { taskPageId: "third-page", nodeType: "box" as const, nodeId: `third-${index}` } : null
  ]).flat().filter((node) => node !== null);
  if (count > localNodes.length * remoteNodes.length * 2) fail(`cannot build ${count} unique directed relations from the benchmark nodes`);
  return Array.from({ length: count }, (_, index) => {
    const pairIndex = Math.floor(index / 2);
    const local = localNodes[pairIndex % localNodes.length];
    const remote = remoteNodes[Math.floor(pairIndex / localNodes.length) % remoteNodes.length];
    if (local === undefined || remote === undefined) fail("benchmark relation endpoint was not built");
    return { relationId: `relation-${index}`, relationTypeIds: ["relation"], source: index % 2 === 0 ? local : remote, target: index % 2 === 0 ? remote : local };
  });
}

function tweakFirstBox(boxes: AnnotationBox[], index: number): AnnotationBox[] {
  return boxes.map((box, boxIndex) => boxIndex === 0 ? { ...box, text: index % 2 === 0 ? "A" : "B" } : box);
}

function assertMeasuredSave(result: { unchanged: boolean; stateVersion: number }, previousVersion: number, db: Database, label: string): void {
  if (result.unchanged || result.stateVersion !== previousVersion + 1) fail(`${label} did not create exactly one current-state update`);
  assertDatabaseIntegrity(db, label);
}

function assertDatabaseIntegrity(db: Database, label: string): void {
  if (!db.query<{ relation_id: string }, []>("SELECT relation_id FROM annotation_relations WHERE relation_id = 'non-incident'").get()) fail(`${label}: non-incident relation was lost`);
  const foreignKeys = db.query<unknown, []>("PRAGMA foreign_key_check").all();
  if (foreignKeys.length !== 0) fail(`${label}: foreign key check failed: ${JSON.stringify(foreignKeys)}`);
}

function request(baseStateVersion: number, baseScopeFingerprint: string, boxes: AnnotationBox[], groups: Parameters<typeof saveTaskPageState>[3]["groups"], relations: AnnotationRelation[]): Parameters<typeof saveTaskPageState>[3] {
  return { contractVersion: 2, baseStateVersion, baseScopeFingerprint, boxes, groups, relations };
}

function percentile(samples: number[], quantile: number): number {
  const sorted = [...samples].sort((left, right) => left - right);
  return sorted[Math.max(0, Math.ceil(sorted.length * quantile) - 1)] ?? 0;
}

function parseOptions(args: string[]): Options {
  const read = (name: string, fallback: number) => { const index = args.indexOf(name); const value = index === -1 ? fallback : Number(args[index + 1]); if (!Number.isInteger(value) || value < 0) fail(`${name} must be a non-negative integer`); return value; };
  const result = { boxes: read("--boxes", 130), groups: read("--groups", 20), relations: read("--relations", 500), warmup: read("--warmup", 10), iterations: read("--iterations", 100) };
  if (result.boxes < 1 || result.iterations < 1) fail("--boxes and --iterations must be at least 1");
  return result;
}

function fail(message: string): never {
  throw new Error(message);
}
