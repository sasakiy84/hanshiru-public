import { error } from "@sveltejs/kit";
import { requireLogin } from "$lib/server/auth";
import { listConsiderations, considerationsPageSize } from "$lib/server/repositories/considerations";
import { listTasksForUser } from "$lib/server/repositories/tasks";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = ({ locals, url }) => {
  const user = requireLogin(locals.currentUser);
  const rawPage = url.searchParams.get("page") ?? "1";
  if (!/^[1-9]\d{0,6}$/.test(rawPage)) throw error(400, { message: "Invalid page." });
  const pageNumber = Number(rawPage);
  const taskId = url.searchParams.get("taskId") || null;
  const result = listConsiderations(user, { page: pageNumber, taskId });
  return { ...result, taskId, tasks: listTasksForUser(user), pageNumber, pageCount: Math.max(1, Math.ceil(result.total / considerationsPageSize)) };
};
