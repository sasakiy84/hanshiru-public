import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { Database } from "bun:sqlite";
import { toSavedAnnotationExportPayload, toTaskExportManifest, pageJsonFileName } from "../src/lib/server/annotation-export";
import { assertSchemaVersion, getDatabasePath } from "../src/lib/server/db";
import { listAnnotationExportTasks } from "../src/lib/server/repositories";

type Options = { output: string | null; taskId: string | null };
type ExportFile = { relativePath: string; value: object };

const options = parseOptions(process.argv.slice(2));
if (options.output === null) fail("usage: bun run annotations:export -- --output <new-directory> [--task-id <task-id>]");
const outputDirectory = resolve(options.output);
if (existsSync(outputDirectory)) fail(`output directory already exists: ${outputDirectory}`);
const sourceSnapshotStartedAt = new Date().toISOString();
const db = new Database(getDatabasePath(), { readonly: true, strict: true });
let files: ExportFile[];
try {
  assertSchemaVersion(db);
  db.run("BEGIN");
  try {
    const tasks = listAnnotationExportTasks(options.taskId, db);
    if (options.taskId !== null && tasks.length === 0) fail(`task was not found: ${options.taskId}`);
    files = tasks.flatMap((task) => {
      const taskFiles: ExportFile[] = [{ relativePath: `${safeSegment(task.task.id)}/task.json`, value: toTaskExportManifest(task, sourceSnapshotStartedAt) }];
      for (const { taskPage, state, imageWidth, imageHeight } of task.pages) {
        if (taskPage.lastSavedAt !== null) taskFiles.push({ relativePath: `${safeSegment(task.task.id)}/${safeSegment(taskPage.documentFolder)}/${safeSegment(pageJsonFileName(taskPage.fileName))}`, value: toSavedAnnotationExportPayload({ taskPage, state, relations: task.relations, imageWidth, imageHeight }) });
      }
      return taskFiles;
    });
    assertUniquePaths(files);
    db.run("COMMIT");
  } catch (caught) {
    if (db.inTransaction) db.run("ROLLBACK");
    throw caught;
  }
} finally {
  db.close();
}

const stagingDirectory = `${outputDirectory}.tmp-${crypto.randomUUID()}`;
try {
  mkdirSync(stagingDirectory, { recursive: true });
  for (const file of files) {
    const target = resolve(stagingDirectory, file.relativePath);
    if (!target.startsWith(`${stagingDirectory}/`)) fail(`unsafe export path: ${file.relativePath}`);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, `${JSON.stringify(file.value, null, 2)}\n`, { flag: "wx" });
  }
  mkdirSync(dirname(outputDirectory), { recursive: true });
  renameSync(stagingDirectory, outputDirectory);
} catch (caught) {
  rmSync(stagingDirectory, { recursive: true, force: true });
  throw caught;
}

const pageCount = files.filter((file) => !file.relativePath.endsWith("/task.json")).length;
const taskCount = files.filter((file) => file.relativePath.endsWith("/task.json")).length;
console.log(`exported ${pageCount} saved page(s) for ${taskCount} task(s): ${outputDirectory}`);

function parseOptions(args: string[]): Options {
  const output = readOption(args, "--output");
  const taskId = readOption(args, "--task-id");
  const known = new Set(["--output", "--task-id"]);
  for (let index = 0; index < args.length; index += 1) {
    if (!known.has(args[index] ?? "") || args[index + 1] === undefined) fail(`invalid argument: ${args[index] ?? ""}`);
    index += 1;
  }
  return { output, taskId };
}

function readOption(args: string[], name: string): string | null {
  const index = args.indexOf(name);
  return index === -1 ? null : args[index + 1] ?? null;
}

function safeSegment(value: string): string {
  if (value === "" || value === "." || value === ".." || value !== basename(value) || value.includes("\\")) fail(`unsafe export path segment: ${value}`);
  return value;
}

function assertUniquePaths(files: ExportFile[]): void {
  const paths = new Set<string>();
  for (const file of files) {
    if (paths.has(file.relativePath)) fail(`duplicate export path: ${file.relativePath}`);
    paths.add(file.relativePath);
  }
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
