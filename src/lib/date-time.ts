const timestampWithMinutePattern = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?$/;

export function formatTimestampToMinute(value: string | null | undefined): string {
  if (value === null || value === undefined || value.trim() === "") return "-";
  const match = timestampWithMinutePattern.exec(value.trim());
  return match === null ? value : `${match[1]} ${match[2]}`;
}
