import { requireLogin } from "$lib/server/auth";
import { readFormString, requiredActionFailure } from "$lib/server/form-actions";
import { listTaskPages, listTasksForUser, submitTask } from "$lib/server/repositories";
import { listTaskConsiderationCounts } from "$lib/server/repositories/considerations";
import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals, url }) => {
  const user = requireLogin(locals.currentUser);
  const considerationCounts = listTaskConsiderationCounts(user);
  const tasks = listTasksForUser(user).map((task) => {
    const pages = listTaskPages(task.id, user);
    return {
      ...task,
      considerationCount: considerationCounts.get(task.id) ?? 0,
      totalPageCount: pages.length,
      unsavedTaskPageCount: pages.filter((page) => page.lastSavedAt === null).length
    };
  });
  const selectedTaskId = url.searchParams.get("taskId") ?? tasks[0]?.id ?? null;
  return {
    tasks,
    selectedTaskId,
    taskPages: selectedTaskId === null ? [] : listTaskPages(selectedTaskId, user)
  };
};

export const actions: Actions = {
  submit: async ({ request, locals }) => {
    const user = requireLogin(locals.currentUser);
    const form = await request.formData();
    const taskId = readFormString(form, "taskId");
    if (taskId === "") return requiredActionFailure(locals.messages.required);
    submitTask(taskId, user);
    return { ok: true };
  }
};
