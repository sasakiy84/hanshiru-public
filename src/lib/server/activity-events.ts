import type { ActivityEventCode, CurrentUser } from "$lib/types/domain";

export const activityEventCodes = [
  "annotation.saved",
  "task.submitted",
  "session.login",
  "session.logout",
  "preference.locale.updated",
  "page.navigated",
  "admin.user.created",
  "admin.user.updated",
  "admin.category.created",
  "admin.category.updated",
  "admin.category_alias.created",
  "admin.category_alias.updated",
  "admin.relation_type.created",
  "admin.relation_type.updated",
  "admin.group_type.created",
  "admin.group_type.updated",
  "admin.relation_type_color_defaults.updated",
  "admin.group_type_color_defaults.updated",
  "admin.relation_type_composite_color.created",
  "admin.relation_type_composite_color.updated",
  "admin.group_type_composite_color.created",
  "admin.group_type_composite_color.updated",
  "admin.settings.updated",
  "admin.metadata.imported",
  "admin.import_source.created",
  "admin.import_source.updated",
  "admin.annotation_snapshots.imported",
  "admin.task.created",
  "admin.task.assigned",
  "admin.task.reviewed",
  "admin.task.returned",
  "admin.task.blocked",
  "admin.task.unblocked",
  "admin.review_comment.created",
  "admin.task_page.returned_to_edit"
] as const satisfies readonly ActivityEventCode[];

type RequiredRole = "authenticated" | "admin";
export type MutationActivityDefinition = { eventCode: ActivityEventCode; requiredRole: RequiredRole };

const annotationSaveDefinition: MutationActivityDefinition = { eventCode: "annotation.saved", requiredRole: "authenticated" };

const actionDefinitions: Readonly<Record<string, Readonly<Record<string, MutationActivityDefinition>>>> = {
  "/tasks": {
    submit: { eventCode: "task.submitted", requiredRole: "authenticated" }
  },
  "/login": {
    logout: { eventCode: "session.logout", requiredRole: "authenticated" }
  },
  "/admin/users": {
    create: { eventCode: "admin.user.created", requiredRole: "admin" },
    update: { eventCode: "admin.user.updated", requiredRole: "admin" }
  },
  "/admin/categories": {
    create: { eventCode: "admin.category.created", requiredRole: "admin" },
    update: { eventCode: "admin.category.updated", requiredRole: "admin" },
    createAlias: { eventCode: "admin.category_alias.created", requiredRole: "admin" },
    updateAlias: { eventCode: "admin.category_alias.updated", requiredRole: "admin" }
  },
  "/admin/graph-types": {
    createRelationType: { eventCode: "admin.relation_type.created", requiredRole: "admin" },
    updateRelationType: { eventCode: "admin.relation_type.updated", requiredRole: "admin" },
    createGroupType: { eventCode: "admin.group_type.created", requiredRole: "admin" },
    updateGroupType: { eventCode: "admin.group_type.updated", requiredRole: "admin" },
    updateRelationTypeColorDefaults: { eventCode: "admin.relation_type_color_defaults.updated", requiredRole: "admin" },
    updateGroupTypeColorDefaults: { eventCode: "admin.group_type_color_defaults.updated", requiredRole: "admin" },
    createRelationTypeCompositeColor: { eventCode: "admin.relation_type_composite_color.created", requiredRole: "admin" },
    updateRelationTypeCompositeColor: { eventCode: "admin.relation_type_composite_color.updated", requiredRole: "admin" },
    createGroupTypeCompositeColor: { eventCode: "admin.group_type_composite_color.created", requiredRole: "admin" },
    updateGroupTypeCompositeColor: { eventCode: "admin.group_type_composite_color.updated", requiredRole: "admin" }
  },
  "/admin/settings": {
    save: { eventCode: "admin.settings.updated", requiredRole: "admin" },
    importMetadata: { eventCode: "admin.metadata.imported", requiredRole: "admin" }
  },
  "/admin/import-sources": {
    create: { eventCode: "admin.import_source.created", requiredRole: "admin" }
  },
  "/admin/import-sources/[importSourceId]": {
    update: { eventCode: "admin.import_source.updated", requiredRole: "admin" },
    importDirectory: { eventCode: "admin.annotation_snapshots.imported", requiredRole: "admin" }
  },
  "/admin/tasks": {
    create: { eventCode: "admin.task.created", requiredRole: "admin" },
    assign: { eventCode: "admin.task.assigned", requiredRole: "admin" },
    review: { eventCode: "admin.task.reviewed", requiredRole: "admin" },
    return: { eventCode: "admin.task.returned", requiredRole: "admin" },
    block: { eventCode: "admin.task.blocked", requiredRole: "admin" },
    unblock: { eventCode: "admin.task.unblocked", requiredRole: "admin" }
  },
  "/admin/preview/[documentFolder]/[pageFileName]": {
    comment: { eventCode: "admin.review_comment.created", requiredRole: "admin" },
    returnToEdit: { eventCode: "admin.task_page.returned_to_edit", requiredRole: "admin" }
  }
};

export function resolveMutationActivity(routeId: string | null, method: string, search: string): MutationActivityDefinition | null {
  if (method !== "POST" || routeId === null) return null;
  if (routeId === "/api/tasks/[taskId]/pages/[taskPageId]/annotations") {
    return search === "" ? annotationSaveDefinition : null;
  }
  const actionMatch = /^\?\/([A-Za-z][A-Za-z0-9]*)$/.exec(search);
  if (actionMatch === null) return null;
  return actionDefinitions[routeId]?.[actionMatch[1]] ?? null;
}

export function actorCanRecordMutation(user: CurrentUser | null, definition: MutationActivityDefinition): user is CurrentUser {
  if (user === null) return false;
  return definition.requiredRole === "authenticated" || user.role === "admin";
}

export function isActivityEventCode(value: string): value is ActivityEventCode {
  return (activityEventCodes as readonly string[]).includes(value);
}
