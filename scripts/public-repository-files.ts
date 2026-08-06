import { existsSync, lstatSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, posix, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

type PublicFileManifest = {
  directories: string[];
  files: string[];
  excludedPaths: string[];
};

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const manifestPath = join(repositoryRoot, "public-files.json");
const manifest = parseManifest(JSON.parse(readFileSync(manifestPath, "utf8")) as unknown);
const requiredDemoImages = [
  "demo-data/dataset/images/文書1/001-002.jpeg",
  "demo-data/dataset/images/文書1/003-004.jpeg",
  "demo-data/dataset/images/文書1/005-006.jpeg",
];
const requiredDemoImageSet = new Set(requiredDemoImages);
const forbiddenArchiveOrDatabaseExtensions = new Set([".db", ".gz", ".pdf", ".sqlite", ".sqlite3", ".tar", ".zip"]);
const publicGitDirectory = join(repositoryRoot, ".git-public");
const secretPattern = "-----BEGIN ([A-Z0-9 ]+ )?PRIVATE KEY-----|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|sk-[A-Za-z0-9]{20,}";

export function isPublicRepositoryPath(inputPath: string): boolean {
  const repositoryPath = normalizeRepositoryPath(inputPath);
  if (repositoryPath === null || matchesPathList(repositoryPath, manifest.excludedPaths)) return false;
  if (manifest.files.includes(repositoryPath)) return true;
  return manifest.directories.some((directory: string) => repositoryPath.startsWith(`${directory}/`));
}

export function auditPublicPaths(inputPaths: string[]): string[] {
  const paths = [...new Set(inputPaths.map(normalizeRepositoryPath).filter((path): path is string => path !== null))].sort();
  const errors: string[] = [];

  for (const repositoryPath of paths) {
    if (!isPublicRepositoryPath(repositoryPath)) {
      errors.push(`path is not public: ${repositoryPath}`);
      continue;
    }
    if (forbiddenArchiveOrDatabaseExtensions.has(posix.extname(repositoryPath).toLowerCase())) {
      errors.push(`archive, PDF, or database file is forbidden: ${repositoryPath}`);
    }
    if (repositoryPath.startsWith("demo-data/dataset/images/") && !requiredDemoImageSet.has(repositoryPath)) {
      errors.push(`unexpected public demo image: ${repositoryPath}`);
    }
  }

  for (const requiredDemoImage of requiredDemoImages) {
    if (!paths.includes(requiredDemoImage)) {
      errors.push(`required public demo image is missing: ${requiredDemoImage}`);
    }
  }
  return errors;
}

export function collectPublicRepositoryFiles(worktree: string = repositoryRoot): string[] {
  const collected = new Set<string>();
  for (const filePath of manifest.files) {
    const absolutePath = join(worktree, filePath);
    if (!existsSync(absolutePath) || !lstatSync(absolutePath).isFile()) {
      throw new Error(`required public file was not found: ${filePath}`);
    }
    collected.add(filePath);
  }
  for (const directory of manifest.directories) {
    collectDirectoryFiles(worktree, join(worktree, directory), collected);
  }
  const files = [...collected].sort();
  const errors = auditPublicPaths(files);
  if (errors.length > 0) throw new Error(errors.join("\n"));
  return files;
}

function collectDirectoryFiles(worktree: string, directory: string, collected: Set<string>): void {
  if (!existsSync(directory)) return;
  for (const entry of readdirSync(directory, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name))) {
    const absolutePath = join(directory, entry.name);
    const repositoryPath = toRepositoryPath(relative(worktree, absolutePath));
    if (matchesPathList(repositoryPath, manifest.excludedPaths)) continue;
    if (entry.isSymbolicLink()) throw new Error(`symbolic links are not allowed in public paths: ${repositoryPath}`);
    if (entry.isDirectory()) {
      collectDirectoryFiles(worktree, absolutePath, collected);
    } else if (entry.isFile() && isPublicRepositoryPath(repositoryPath)) {
      collected.add(repositoryPath);
    }
  }
}

function parseManifest(value: unknown): PublicFileManifest {
  if (typeof value !== "object" || value === null) throw new Error("public file manifest must be an object");
  const record = value as Record<string, unknown>;
  return {
    directories: parsePathArray(record.directories, "directories"),
    files: parsePathArray(record.files, "files"),
    excludedPaths: parsePathArray(record.excludedPaths, "excludedPaths"),
  };
}

function parsePathArray(value: unknown, fieldName: string): string[] {
  if (!Array.isArray(value) || !value.every((entry: unknown) => typeof entry === "string" && normalizeRepositoryPath(entry) === entry)) {
    throw new Error(`public file manifest ${fieldName} must contain normalized repository paths`);
  }
  return [...new Set(value)].sort();
}

function normalizeRepositoryPath(inputPath: string): string | null {
  const repositoryPath = toRepositoryPath(inputPath.replace(/^\.\//, ""));
  if (repositoryPath === "" || posix.isAbsolute(repositoryPath) || repositoryPath.includes("\0")) return null;
  if (repositoryPath.split("/").some((segment: string) => segment === "" || segment === "." || segment === "..")) return null;
  return repositoryPath;
}

function toRepositoryPath(inputPath: string): string {
  return sep === "/" ? inputPath : inputPath.split(sep).join("/");
}

function matchesPathList(repositoryPath: string, paths: string[]): boolean {
  return paths.some((excludedPath: string) => repositoryPath === excludedPath || repositoryPath.startsWith(`${excludedPath}/`));
}

function runPublicGit(arguments_: string[], input?: Buffer): string {
  const result = spawnSync("git", ["--git-dir", publicGitDirectory, "--work-tree", repositoryRoot, ...arguments_], {
    cwd: repositoryRoot,
    encoding: "utf8",
    input,
  });
  if (result.status !== 0) {
    throw new Error((result.stderr || result.stdout || `git exited with status ${result.status}`).trim());
  }
  return result.stdout;
}

function initializePublicRepository(): void {
  if (existsSync(publicGitDirectory)) throw new Error(".git-public already exists; refusing to replace it");
  runPublicGit(["init", "--initial-branch=main"]);
  writeFileSync(join(publicGitDirectory, "info", "exclude"), [
    "/.git/",
    "/.git-public/",
    "/.agents/",
    "/.devcontainer/",
    "/.playwright-cli/",
    "/.vscode/",
    "/data/",
    "/docs/",
    "/layout-engine-playground/",
    "/plans/",
    "/playwright/",
    "/AGENTS.md",
    "/README.private.md",
    "/REVIEW.md",
    "/tests/azure-box-json-builder.test.ts",
    "/tests/codex-sdk-iterative-annotate.test.ts",
    "/文書1.pdf",
    "",
  ].join("\n"));
  console.log(`initialized public Git directory: ${publicGitDirectory}`);
}

function stagePublicFiles(): void {
  const files = collectPublicRepositoryFiles();
  runPublicGit(["add", "--pathspec-from-file=-", "--pathspec-file-nul"], Buffer.from(`${files.join("\0")}\0`));
  console.log(`staged public files: ${files.length}`);
}

function listTrackedFilesAtRevision(revision: string): string[] {
  return runPublicGit(["ls-tree", "-r", "--name-only", "-z", revision]).split("\0").filter(Boolean);
}

function findHighConfidenceSecrets(revision: string | null): string[] {
  const arguments_ = revision === null
    ? ["grep", "--cached", "-I", "-n", "-E", "-e", secretPattern]
    : ["grep", "-I", "-n", "-E", "-e", secretPattern, revision];
  const result = spawnSync("git", ["--git-dir", publicGitDirectory, "--work-tree", repositoryRoot, ...arguments_], {
    cwd: repositoryRoot,
    encoding: "utf8",
  });
  if (result.status === 1) return [];
  if (result.status !== 0) throw new Error((result.stderr || result.stdout || `git grep exited with status ${result.status}`).trim());
  return result.stdout.trim().split("\n").filter(Boolean);
}

function auditPublicRepository(): void {
  const tracked = runPublicGit(["ls-files", "-z"]).split("\0").filter(Boolean);
  const revisions = runPublicGit(["rev-list", "--all"]).trim().split("\n").filter(Boolean);
  const historicalPaths = revisions.flatMap(listTrackedFilesAtRevision);
  const errors = auditPublicPaths([...tracked, ...historicalPaths]);

  const configuredEmail = runPublicGit(["config", "--get", "user.email"]).trim();
  const authorEmails = runPublicGit(["log", "--all", "--format=%ae"]).trim().split("\n").filter(Boolean);
  for (const email of new Set(authorEmails)) {
    if (configuredEmail === "" || email !== configuredEmail) errors.push(`commit author email is not the configured public identity: ${email}`);
  }
  for (const match of [...findHighConfidenceSecrets(null), ...revisions.flatMap((revision: string) => findHighConfidenceSecrets(revision))]) {
    errors.push(`high-confidence secret pattern was found: ${match}`);
  }
  if (errors.length > 0) throw new Error(errors.join("\n"));
  console.log(`public repository audit passed: ${new Set([...tracked, ...historicalPaths]).size} paths, ${revisions.length} commits`);
}

function printUsage(): void {
  console.error("usage: bun scripts/public-repository-files.ts <init|list|stage|audit>");
}

if (import.meta.main) {
  const command = process.argv[2];
  try {
    if (command === "init") initializePublicRepository();
    else if (command === "list") console.log(collectPublicRepositoryFiles().join("\n"));
    else if (command === "stage") stagePublicFiles();
    else if (command === "audit") auditPublicRepository();
    else {
      printUsage();
      process.exitCode = 2;
    }
  } catch (caught) {
    console.error(caught instanceof Error ? caught.message : String(caught));
    process.exitCode = 1;
  }
}
