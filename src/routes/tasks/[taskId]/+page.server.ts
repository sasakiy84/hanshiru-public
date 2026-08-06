import { error } from "@sveltejs/kit";
import { requireLogin } from "$lib/server/auth";
import { buildImageUrl, listTaskPages, listTasksForUser } from "$lib/server/repositories";
import type { PageServerLoad } from "./$types";
import type { AnnotationTaskPage } from "$lib/types/domain";

type TaskPagePreview = AnnotationTaskPage & {
  imageUrl: string;
};

export const load: PageServerLoad = async ({ locals, params }) => {
  const user = requireLogin(locals.currentUser);
  const task = listTasksForUser(user).find((item) => item.id === params.taskId) ?? null;
  if (task === null) throw error(404, { message: "Task was not found." });
  const taskPages: TaskPagePreview[] = listTaskPages(task.id, user).map((page: AnnotationTaskPage) => ({
    ...page,
    imageUrl: buildImageUrl(page.documentFolder, page.fileName)
  }));
  return { task, taskPages };
};
