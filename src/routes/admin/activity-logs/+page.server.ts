import { requireAdmin } from "$lib/server/auth";
import { parseActivityLogActorUserId, parseActivityLogDateTime, parseActivityLogEventCodes, parseActivityLogPage, toActivityLogExclusiveMinute } from "$lib/server/activity-log-filters";
import { listActivityLogActors, listActivityLogEventCodes, listActivityLogs } from "$lib/server/repositories/activity-logs";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals, url }) => {
  const user = requireAdmin(locals.currentUser);
  const selectedEventCodes = parseActivityLogEventCodes(url.searchParams.getAll("event"));
  const actors = listActivityLogActors(user);
  const requestedActorUserId = parseActivityLogActorUserId(url.searchParams.get("user"));
  const actorUserId = actors.some((actor) => actor.id === requestedActorUserId) ? requestedActorUserId : null;
  const fromValue = normalizeDateTimeInput(url.searchParams.get("from"));
  const toValue = normalizeDateTimeInput(url.searchParams.get("to"));
  const result = listActivityLogs({
    actorUserId,
    eventCodes: selectedEventCodes,
    fromInclusive: parseActivityLogDateTime(fromValue === "" ? null : fromValue),
    toExclusive: toActivityLogExclusiveMinute(toValue === "" ? null : toValue),
    page: parseActivityLogPage(url.searchParams.get("page"))
  }, user);
  const eventCodes: string[] = [...listActivityLogEventCodes(user)];
  for (const eventCode of selectedEventCodes) {
    if (!eventCodes.includes(eventCode)) eventCodes.push(eventCode);
  }
  eventCodes.sort();
  const filters = { events: selectedEventCodes, user: actorUserId ?? "", from: fromValue, to: toValue };
  return {
    ...result,
    actors,
    eventCodes,
    filters,
    previousUrl: result.page > 1 ? buildPageUrl(filters, result.page - 1) : null,
    nextUrl: result.page < result.pageCount ? buildPageUrl(filters, result.page + 1) : null
  };
};

function normalizeDateTimeInput(value: string | null): string {
  return parseActivityLogDateTime(value) === null ? "" : value ?? "";
}

function buildPageUrl(filters: { events: string[]; user: string; from: string; to: string }, page: number): string {
  const search = new URLSearchParams();
  for (const eventCode of filters.events) search.append("event", eventCode);
  if (filters.user !== "") search.set("user", filters.user);
  if (filters.from !== "") search.set("from", filters.from);
  if (filters.to !== "") search.set("to", filters.to);
  if (page > 1) search.set("page", String(page));
  const query = search.toString();
  return query === "" ? "?" : `?${query}`;
}
