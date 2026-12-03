import { describe, expect, it } from "vitest";
import { actorCanRecordMutation, resolveMutationActivity } from "../src/lib/server/activity-events";
import type { CurrentUser } from "../src/lib/types/domain";

const annotator: CurrentUser = { id: "annotator", loginId: "annotator", displayName: "Annotator", role: "annotator", locale: "ja" };
const admin: CurrentUser = { ...annotator, id: "admin", loginId: "admin", displayName: "Admin", role: "admin" };

describe("activity event resolver", () => {
  it.each([
    ["/api/tasks/[taskId]/pages/[taskPageId]/annotations", "", "annotation.saved"],
    ["/tasks", "?/submit", "task.submitted"],
    ["/admin/users", "?/update", "admin.user.updated"],
    ["/admin/categories", "?/save", "admin.category_settings.updated"],
    ["/admin/graph-types", "?/createGroupTypeCompositeColor", "admin.group_type_composite_color.created"],
    ["/admin/import-sources", "?/save", "admin.settings.updated"],
    ["/admin/preview/[documentFolder]/[pageFileName]", "?/returnToEdit", "admin.task_page.returned_to_edit"]
  ])("maps %s %s to %s", (routeId, search, eventCode) => {
    expect(resolveMutationActivity(routeId, "POST", search)?.eventCode).toBe(eventCode);
  });

  it.each([
    ["GET", "/tasks", "?/submit"],
    ["POST", "/tasks", "?/submit&other=1"],
    ["POST", "/tasks", "?/submit=value"],
    ["POST", "/tasks", "?%2Fsubmit"],
    ["POST", "/tasks", "?/unknown"],
    ["POST", "/api/tasks/[taskId]/pages/[taskPageId]/annotations", "?cache=1"],
    ["POST", "/api/tasks/[taskId]/pages/[taskPageId]/vlm/graph-type-candidates", ""],
    ["POST", "/documents/[documentFolder]/[pageFileName]/preview", ""]
  ])("fails closed for %s %s %s", (method, routeId, search) => {
    expect(resolveMutationActivity(routeId, method, search)).toBeNull();
  });

  it("requires the mapped actor role before recording redirects as success", () => {
    const adminDefinition = resolveMutationActivity("/admin/users", "POST", "?/update")!;
    const taskDefinition = resolveMutationActivity("/tasks", "POST", "?/submit")!;
    expect(actorCanRecordMutation(null, adminDefinition)).toBe(false);
    expect(actorCanRecordMutation(annotator, adminDefinition)).toBe(false);
    expect(actorCanRecordMutation(admin, adminDefinition)).toBe(true);
    expect(actorCanRecordMutation(annotator, taskDefinition)).toBe(true);
  });
});
