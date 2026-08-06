const dateTimeMinutePattern = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const eventCodePattern = /^[a-z0-9]+(?:[._][a-z0-9]+)*$/;
const controlCharacterPattern = /[\u0000-\u001f\u007f]/;

export function parseActivityLogDateTime(value: string | null): string | null {
  if (value === null) return null;
  const match = dateTimeMinutePattern.exec(value);
  if (match === null) return null;
  const [, yearText, monthText, dayText, hourText, minuteText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const timestamp = Date.UTC(year, month - 1, day, hour, minute);
  const parsed = new Date(timestamp);
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day || parsed.getUTCHours() !== hour || parsed.getUTCMinutes() !== minute) return null;
  return parsed.toISOString();
}

export function toActivityLogExclusiveMinute(value: string | null): string | null {
  const parsed = parseActivityLogDateTime(value);
  return parsed === null ? null : new Date(Date.parse(parsed) + 60_000).toISOString();
}

export function parseActivityLogEventCode(value: string | null): string | null {
  if (value === null || value === "") return null;
  return value.length <= 100 && eventCodePattern.test(value) ? value : null;
}

export function parseActivityLogEventCodes(values: string[]): string[] {
  const eventCodes: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const eventCode = parseActivityLogEventCode(value);
    if (eventCode === null || seen.has(eventCode)) continue;
    seen.add(eventCode);
    eventCodes.push(eventCode);
    if (eventCodes.length === 100) break;
  }
  return eventCodes;
}

export function parseActivityLogActorUserId(value: string | null): string | null {
  if (value === null || value === "") return null;
  return value.length <= 255 && !controlCharacterPattern.test(value) ? value : null;
}

export function parseActivityLogPage(value: string | null): number {
  if (value === null || !/^\d+$/.test(value)) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page) && page >= 1 ? page : 1;
}
