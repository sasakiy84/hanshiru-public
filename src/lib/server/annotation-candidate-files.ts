// 候補ルートと画像の相対パスから必要なJSONだけを読み、共有領域には書き込まない。
import {
  constants,
  readdirSync,
  accessSync,
  openSync,
  closeSync,
  fstatSync,
  readSync,
  realpathSync,
  statSync,
} from "node:fs";
import { basename, extname, isAbsolute, relative, resolve } from "node:path";
import { error } from "@sveltejs/kit";
import { isSafeDatasetPathSegment } from "./dataset-files";
import { parseBoxJsonDocument } from "./box-json";
import type {
  AnnotationDocument,
  AnnotationImportSource,
} from "../types/domain";

const maxCandidateBytes = 32 * 1024 * 1024;

type CandidatePage = {
  directoryPath: string;
  documentFolder: string;
  pageFileName: string;
};

export function validateCandidateDirectory(directoryPath: string): string {
  const directory = directoryPath.trim();
  if (directory === "")
    throw error(400, { message: "Candidate directory is required." });
  try {
    const root = realpathSync(resolve(directory));
    if (!statSync(root).isDirectory()) throw new Error("Not a directory");
    accessSync(root, constants.R_OK | constants.X_OK);
    return root;
  } catch {
    throw error(400, { message: "Candidate directory is unavailable." });
  }
}

// 候補元フォルダだけを列挙し、配下のJSONはまだ読まない。
export function listAnnotationSourceDirectories(
  directoryPath: string,
): AnnotationImportSource[] {
  try {
    const root = validateCandidateDirectory(directoryPath);
    return readdirSync(root, { withFileTypes: true })
      .flatMap((entry): AnnotationImportSource[] => {
        if (
          !entry.isDirectory() ||
          entry.name.startsWith(".") ||
          !isSafeDatasetPathSegment(entry.name)
        )
          return [];
        try {
          const path = realpathSync(resolve(root, entry.name));
          const relativePath = relative(root, path);
          if (
            relativePath === "" ||
            relativePath.startsWith("..") ||
            isAbsolute(relativePath) ||
            !statSync(path).isDirectory()
          )
            return [];
          return [{ id: entry.name, name: entry.name, directoryPath: path }];
        } catch {
          return [];
        }
      })
      .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  } catch {
    return [];
  }
}

export function hasAnnotationCandidateFile(input: CandidatePage): boolean {
  try {
    const path = candidateFilePath(input);
    if (path === null) return false;
    const info = statSync(path);
    if (!info.isFile() || info.size > maxCandidateBytes) return false;
    accessSync(path, constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

function candidateFilePath(input: CandidatePage): string | null {
  if (input.directoryPath === "") return null;
  if (
    !isSafeDatasetPathSegment(input.documentFolder) ||
    !isSafeDatasetPathSegment(input.pageFileName)
  ) {
    throw error(400, { message: "Candidate page path is invalid." });
  }
  const root = validateCandidateDirectory(input.directoryPath);
  const fileName = `${basename(input.pageFileName, extname(input.pageFileName))}.json`;
  let path: string;
  try {
    path = realpathSync(resolve(root, input.documentFolder, fileName));
  } catch (caught) {
    if (caught instanceof Error && "code" in caught && caught.code === "ENOENT")
      return null;
    throw error(400, { message: "Candidate file is unavailable." });
  }
  const relativePath = relative(root, path);
  if (relativePath.startsWith("..") || isAbsolute(relativePath))
    throw error(400, { message: "Candidate file is outside its directory." });
  return path;
}

export function readAnnotationCandidateFile(input: CandidatePage & {
  imageUrl: string;
}): AnnotationDocument | null {
  const path = candidateFilePath(input);
  if (path === null) return null;
  let descriptor: number | undefined;
  try {
    descriptor = openSync(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    const info = fstatSync(descriptor);
    if (!info.isFile() || info.size > maxCandidateBytes)
      throw new Error("Invalid candidate file");
    const buffer = Buffer.alloc(info.size + 1);
    let length = 0;
    while (length < buffer.length) {
      const count = readSync(
        descriptor,
        buffer,
        length,
        buffer.length - length,
        length,
      );
      if (count === 0) break;
      length += count;
    }
    if (length !== info.size)
      throw new Error("Candidate file changed during reading");
    const payload: unknown = JSON.parse(
      buffer.subarray(0, length).toString("utf8"),
    );
    return parseBoxJsonDocument({ ...input, payload });
  } catch {
    throw error(400, { message: "Candidate JSON is invalid or unavailable." });
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
}
