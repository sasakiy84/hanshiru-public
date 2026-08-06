export function decodeActivityPath(path: string): string {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
}
