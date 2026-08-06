import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { Database } from "bun:sqlite";
import { planUnclassifiedCategoryBackfill, type SavedCategorySourceBox } from "../src/lib/annotation/category-backfill";
import { pageJsonFileName } from "../src/lib/server/annotation-export";
import { assertSchemaVersion, getDatabasePath } from "../src/lib/server/db";
import { listAnnotationExportTasks, listCategories } from "../src/lib/server/repositories";
import { retrieveTaskEditorState, saveTaskPageState } from "../src/lib/server/repositories/task-state";
import type { AnnotationBox, CurrentUser } from "../src/lib/types/domain";

type Options = { taskId: string; savedDirectory: string; archive: string; actorUserId: string; iouThreshold: number; outputPlan: string | null; applyPlan: string | null };
type Assignment = { boxId: string; sourceBoxId: string; iou: number; beforeCategoryIds: []; afterCategoryIds: string[] };
type BackfillPagePlan = { taskPageId: string; pageFileName: string; sourceFile: string; baseScopeFingerprint: string; assignments: Assignment[]; unmatchedBoxIds: string[] };
type BackfillPlanPayload = { taskId: string; documentFolder: string; workflowStatus: string; actorUserId: string; archive: { path: string; sha256: string }; savedDirectory: string; iouThreshold: number; baseTaskStateVersion: number; pages: BackfillPagePlan[]; summary: { pageCount: number; changedPageCount: number; assignmentCount: number; unmatchedCount: number } };
type BuiltPlan = { payload: BackfillPlanPayload; pageBoxes: Map<string, AnnotationBox[]> };

const options = parseOptions(process.argv.slice(2));
const databasePath = resolve(getDatabasePath());
const db = new Database(databasePath, { readonly: options.applyPlan === null, strict: true });
try {
  if (options.applyPlan !== null) db.run("PRAGMA foreign_keys = ON");
  assertSchemaVersion(db);
  const built = buildPlan(db, options);
  const payloadHash = hashJson(built.payload);
  if (options.outputPlan !== null) {
    const outputPath = resolve(options.outputPlan);
    if (existsSync(outputPath)) fail(`plan already exists: ${outputPath}`);
    writeFileSync(outputPath, `${JSON.stringify({ formatVersion: 2, createdAt: new Date().toISOString(), sourceDatabasePath: databasePath, payloadHash, payload: built.payload }, null, 2)}\n`, { flag: "wx" });
    console.log(JSON.stringify({ mode: "dry-run", outputPlan: outputPath, payloadHash, ...built.payload.summary }, null, 2));
  } else if (options.applyPlan !== null) {
    const stored = readStoredPlan(resolve(options.applyPlan));
    if (resolve(stored.sourceDatabasePath) === databasePath) fail("refusing to apply directly to the source database; apply the fixed plan to a staged database copy");
    if (stored.payloadHash !== hashJson(stored.payload)) fail("stored plan payload hash is invalid");
    if (stored.payloadHash !== payloadHash || JSON.stringify(stored.payload) !== JSON.stringify(built.payload)) fail("current database/archive state does not match the fixed dry-run plan");
    applyPlan(db, options, built);
    console.log(JSON.stringify({ mode: "apply", databasePath, payloadHash, ...built.payload.summary }, null, 2));
  }
} finally {
  db.close();
}

function buildPlan(db: Database, options: Options): BuiltPlan {
  const tasks = listAnnotationExportTasks(options.taskId, db);
  if (tasks.length !== 1) fail(`task was not found: ${options.taskId}`);
  const task = tasks[0];
  if (task.task.workflowStatus !== "in_progress") fail(`task must be in_progress, got: ${task.task.workflowStatus}`);
  const actor = retrieveActor(options.actorUserId, db);
  if (actor.role !== "admin") fail("backfill actor must be an admin user");
  const { categoryById, categoryIdsByName } = categoryLookups(db);
  const savedDirectory = resolve(options.savedDirectory);
  const pageBoxes = new Map<string, AnnotationBox[]>();
  const pages: BackfillPagePlan[] = [];
  const conflicts: Array<{ pageFileName: string; conflicts: unknown[] }> = [];

  for (const { taskPage, state } of task.pages) {
    if (taskPage.lastSavedAt === null) fail(`task page has no saved current state: ${taskPage.fileName}`);
    const sourceFile = resolve(join(savedDirectory, pageJsonFileName(taskPage.fileName)));
    if (!sourceFile.startsWith(`${savedDirectory}/`) || !existsSync(sourceFile)) fail(`saved annotation file was not found: ${sourceFile}`);
    const sourceBoxes = parseSavedSourceBoxes(sourceFile, task.document.folderName, taskPage.fileName, categoryById, categoryIdsByName);
    const match = planUnclassifiedCategoryBackfill(state.boxes, sourceBoxes, options.iouThreshold);
    if (match.conflicts.length !== 0) conflicts.push({ pageFileName: taskPage.fileName, conflicts: match.conflicts });
    const assignments = match.assignments.map((assignment): Assignment => ({ boxId: assignment.boxId, sourceBoxId: assignment.sourceBoxId, iou: assignment.iou, beforeCategoryIds: [], afterCategoryIds: assignment.categoryIds }));
    const categoriesByBoxId = new Map(assignments.map((assignment) => [assignment.boxId, assignment.afterCategoryIds]));
    pageBoxes.set(taskPage.id, state.boxes.map((box) => categoriesByBoxId.has(box.boxId) ? { ...box, categoryIds: categoriesByBoxId.get(box.boxId) ?? [] } : box));
    const editorState = retrieveTaskEditorState(task.task.id, taskPage.id, actor, db);
    pages.push({ taskPageId: taskPage.id, pageFileName: taskPage.fileName, sourceFile, baseScopeFingerprint: editorState.scopeFingerprint, assignments, unmatchedBoxIds: match.unmatchedBoxIds });
  }
  if (conflicts.length !== 0) fail(`category backfill conflicts:\n${JSON.stringify(conflicts, null, 2)}`);
  const assignmentCount = pages.reduce((sum, page) => sum + page.assignments.length, 0);
  const unmatchedCount = pages.reduce((sum, page) => sum + page.unmatchedBoxIds.length, 0);
  return { payload: { taskId: task.task.id, documentFolder: task.document.folderName, workflowStatus: task.task.workflowStatus, actorUserId: actor.id, archive: { path: resolve(options.archive), sha256: hashFile(resolve(options.archive)) }, savedDirectory, iouThreshold: options.iouThreshold, baseTaskStateVersion: task.stateVersion, pages, summary: { pageCount: pages.length, changedPageCount: pages.filter((page) => page.assignments.length !== 0).length, assignmentCount, unmatchedCount } }, pageBoxes };
}

function applyPlan(db: Database, options: Options, built: BuiltPlan): void {
  const actor = retrieveActor(options.actorUserId, db);
  let expectedVersion = built.payload.baseTaskStateVersion;
  for (const pagePlan of built.payload.pages) {
    if (pagePlan.assignments.length === 0) continue;
    const state = retrieveTaskEditorState(options.taskId, pagePlan.taskPageId, actor, db);
    if (state.scopeFingerprint !== pagePlan.baseScopeFingerprint) fail(`page scope changed before apply: ${pagePlan.pageFileName}`);
    const result = saveTaskPageState(options.taskId, pagePlan.taskPageId, actor, { contractVersion: 2, baseStateVersion: state.stateVersion, baseScopeFingerprint: state.scopeFingerprint, boxes: built.pageBoxes.get(pagePlan.taskPageId) ?? fail(`updated boxes are missing: ${pagePlan.pageFileName}`), groups: state.page.groups, relations: state.relations }, db);
    expectedVersion += 1;
    if (result.unchanged || result.stateVersion !== expectedVersion) fail(`current state was not updated as planned: ${pagePlan.pageFileName}`);
  }
  assertAppliedDatabase(db, built, actor, expectedVersion);
}

function assertAppliedDatabase(db: Database, built: BuiltPlan, actor: CurrentUser, expectedVersion: number): void {
  const task = listAnnotationExportTasks(built.payload.taskId, db)[0];
  if (task.task.workflowStatus !== "in_progress" || task.stateVersion !== expectedVersion) fail("task metadata changed unexpectedly");
  let unlabeledCount = 0;
  for (const pagePlan of built.payload.pages) {
    const state = retrieveTaskEditorState(built.payload.taskId, pagePlan.taskPageId, actor, db);
    const expectedBoxes = built.pageBoxes.get(pagePlan.taskPageId) ?? fail(`expected boxes are missing: ${pagePlan.pageFileName}`);
    if (JSON.stringify(state.page.boxes) !== JSON.stringify(expectedBoxes)) fail(`box data outside the plan changed: ${pagePlan.pageFileName}`);
    unlabeledCount += state.page.boxes.filter((box) => box.categoryIds.length === 0).length;
  }
  if (unlabeledCount !== built.payload.summary.unmatchedCount) fail(`unexpected post-apply unlabeled count: ${unlabeledCount}`);
  if (db.query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'annotation_operations'").get() !== null) fail("annotation operation history must not exist in schema 4");
  if (db.query<{ integrity_check: string }, []>("PRAGMA integrity_check").get()?.integrity_check !== "ok") fail("SQLite integrity_check failed");
}

function categoryLookups(db: Database): { categoryById: Map<string, string>; categoryIdsByName: Map<string, string[]> } {
  const categories = listCategories(db);
  const categoryById = new Map(categories.map((category) => [category.id, category.id]));
  const categoryIdsByName = new Map<string, string[]>();
  for (const category of categories) categoryIdsByName.set(category.name, [...(categoryIdsByName.get(category.name) ?? []), category.id]);
  return { categoryById, categoryIdsByName };
}

function parseSavedSourceBoxes(sourceFile: string, documentFolder: string, pageFileNameValue: string, categoryById: Map<string, string>, categoryIdsByName: Map<string, string[]>): SavedCategorySourceBox[] {
  let parsed: unknown;
  try { parsed = JSON.parse(readFileSync(sourceFile, "utf8")); } catch (caught) { fail(`invalid saved annotation JSON: ${sourceFile}: ${caught instanceof Error ? caught.message : String(caught)}`); }
  if (!isRecord(parsed) || !isRecord(parsed.annotations) || !Array.isArray(parsed.annotations.boxes)) fail(`saved annotation must contain annotations.boxes: ${sourceFile}`);
  if (!isRecord(parsed.metadata) || parsed.metadata.textbookFolder !== documentFolder || parsed.metadata.page !== pageFileNameValue) fail(`saved annotation metadata does not match task page: ${sourceFile}`);
  return parsed.annotations.boxes.map((value, index) => {
    if (!isRecord(value)) fail(`saved box must be an object: ${sourceFile}#${index}`);
    const xyxy = value.xyxy_normalized ?? value.xyxyNormalized;
    if (!isNumberTuple4(xyxy)) fail(`saved box has invalid normalized coordinates: ${sourceFile}#${index}`);
    const categoryIds = parseClassLabels(value.class, sourceFile, index).map((label) => { const byId = categoryById.get(label); if (byId !== undefined) return byId; const byName = categoryIdsByName.get(label) ?? []; if (byName.length !== 1) fail(`saved class does not resolve to exactly one category: ${sourceFile}#${index}: ${label}`); return byName[0]; });
    return { sourceBoxId: `${basename(sourceFile)}#${index}`, xyxyNormalized: xyxy, categoryIds };
  });
}

function parseClassLabels(value: unknown, sourceFile: string, index: number): string[] {
  const labels = typeof value === "string" ? [value] : value;
  if (!Array.isArray(labels) || labels.length === 0 || !labels.every((label): label is string => typeof label === "string" && label.trim() !== "")) fail(`saved box has invalid class labels: ${sourceFile}#${index}`);
  return labels;
}

function retrieveActor(userId: string, db: Database): CurrentUser {
  const row = db.query<{ id: string; login_id: string; display_name: string; role: "admin" | "annotator"; locale: "ja" | "en" | null }, [string]>("SELECT id, login_id, display_name, role, locale FROM users WHERE id = ?").get(userId);
  if (row === null) fail(`actor user was not found: ${userId}`);
  return { id: row.id, loginId: row.login_id, displayName: row.display_name, role: row.role, locale: row.locale };
}

function readStoredPlan(path: string): { sourceDatabasePath: string; payloadHash: string; payload: unknown } {
  let value: unknown;
  try { value = JSON.parse(readFileSync(path, "utf8")); } catch (caught) { fail(`invalid plan JSON: ${caught instanceof Error ? caught.message : String(caught)}`); }
  if (!isRecord(value) || value.formatVersion !== 2 || typeof value.sourceDatabasePath !== "string" || typeof value.payloadHash !== "string" || !isRecord(value.payload)) fail("invalid category backfill plan");
  return { sourceDatabasePath: value.sourceDatabasePath, payloadHash: value.payloadHash, payload: value.payload };
}

function parseOptions(args: string[]): Options {
  const taskId = requireOption(args, "--task-id"); const savedDirectory = requireOption(args, "--saved-directory"); const archive = requireOption(args, "--archive"); const actorUserId = requireOption(args, "--actor-user-id"); const iouThreshold = Number(readOption(args, "--iou-threshold") ?? "0.9"); const outputPlan = readOption(args, "--output-plan"); const applyPlan = readOption(args, "--apply-plan");
  if ((outputPlan === null) === (applyPlan === null)) fail("specify exactly one of --output-plan or --apply-plan");
  const known = new Set(["--task-id", "--saved-directory", "--archive", "--actor-user-id", "--iou-threshold", "--output-plan", "--apply-plan"]);
  for (let index = 0; index < args.length; index += 2) if (!known.has(args[index] ?? "") || args[index + 1] === undefined) fail(`invalid argument: ${args[index] ?? ""}`);
  return { taskId, savedDirectory, archive, actorUserId, iouThreshold, outputPlan, applyPlan };
}

function requireOption(args: string[], name: string): string { return readOption(args, name) ?? fail(`missing required option: ${name}`); }
function readOption(args: string[], name: string): string | null { const index = args.indexOf(name); return index === -1 ? null : args[index + 1] ?? null; }
function hashFile(path: string): string { return createHash("sha256").update(readFileSync(path)).digest("hex"); }
function hashJson(value: unknown): string { return createHash("sha256").update(JSON.stringify(value)).digest("hex"); }
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function isNumberTuple4(value: unknown): value is [number, number, number, number] { return Array.isArray(value) && value.length === 4 && value.every((part) => typeof part === "number" && Number.isFinite(part)); }
function fail(message: string): never { throw new Error(message); }
