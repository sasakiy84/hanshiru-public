import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { Database } from "bun:sqlite";
import { toSavedAnnotationExportPayload, toTaskExportManifest, pageJsonFileName } from "../src/lib/server/annotation-export";
import { assertSchemaVersion, getDatabasePath } from "../src/lib/server/db";
import { readDocumentImageDimensions, DocumentImageDimensionsError, type ImageDimensions } from "../src/lib/server/document-image-dimensions";
import { buildImageUrl, retrieveImageRootDirectory, listAnnotationExportTasks } from "../src/lib/server/repositories";

type Options = { output: string | null; taskId: string | null };
type ExportFile = { relativePath: string; value: object };

const options = parseOptions(process.argv.slice(2));
if (options.output === null) fail("usage: bun run annotations:export -- --output <new-directory> [--task-id <task-id>]");
const outputDirectory = resolve(options.output);
if (existsSync(outputDirectory)) fail(`output directory already exists: ${outputDirectory}`);
const sourceSnapshotStartedAt = new Date().toISOString();
const db = new Database(getDatabasePath(), { readonly: true, strict: true });
let imageRootDirectory: string;
let tasks: ReturnType<typeof listAnnotationExportTasks>;
const imageReferences = new Map<string, string>();
try {
  assertSchemaVersion(db);
  db.run("BEGIN");
  try {
    imageRootDirectory = retrieveImageRootDirectory(db);
    tasks = listAnnotationExportTasks(options.taskId, db);
    if (options.taskId !== null && tasks.length === 0) fail(`task was not found: ${options.taskId}`);
    for (const task of tasks) {
      for (const { taskPage } of task.pages) {
        if (taskPage.lastSavedAt !== null) imageReferences.set(taskPage.id, buildImageUrl(taskPage.documentFolder, taskPage.fileName, db));
      }
    }
    db.run("COMMIT");
  } catch (caught) {
    if (db.inTransaction) db.run("ROLLBACK");
    throw caught;
  }
} finally {
  db.close();
}

// DB snapshotの取得後に画像を読み、長いread transactionを作らない。
const files: ExportFile[] = [];
const dimensionsByImage = new Map<string, ImageDimensions>();
for (const task of tasks) {
  files.push({ relativePath: `${safeSegment(task.task.id)}/task.json`, value: toTaskExportManifest(task, sourceSnapshotStartedAt) });
  for (const { taskPage, state } of task.pages) {
    if (taskPage.lastSavedAt === null) continue;
    const imageReference = imageReferences.get(taskPage.id);
    if (imageReference === undefined) fail("export image reference is missing");
    let dimensions = dimensionsByImage.get(imageReference);
    if (dimensions === undefined) {
      try {
        dimensions = await readDocumentImageDimensions({ imageReference, imageRootDirectory, fetch: globalThis.fetch, allowedOrigin: /^https?:\/\//.test(imageReference) ? new URL(imageReference).origin : undefined });
      } catch (caught) {
        if (caught instanceof DocumentImageDimensionsError) fail(`cannot read image dimensions: ${taskPage.documentFolder}/${taskPage.fileName}`);
        throw caught;
      }
      dimensionsByImage.set(imageReference, dimensions);
    }
    files.push({ relativePath: `${safeSegment(task.task.id)}/${safeSegment(taskPage.documentFolder)}/${safeSegment(pageJsonFileName(taskPage.fileName))}`, value: toSavedAnnotationExportPayload({ taskPage, state, relations: task.relations, imageWidth: dimensions.width, imageHeight: dimensions.height }) });
  }
}
assertUniquePaths(files);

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
