export const LIST_ROLES = ["owner", "editor", "viewer"] as const;

export type ListRole = (typeof LIST_ROLES)[number];

export function isListRole(value: string): value is ListRole {
  return value === "owner" || value === "editor" || value === "viewer";
}

/** Owner and editor may create, edit, complete, reorder, and delete tasks/steps. */
export function canEditTasks(role: ListRole): boolean {
  return role === "owner" || role === "editor";
}

/** Only the owner may rename, reorder, delete, or transfer the list. */
export function canManageList(role: ListRole): boolean {
  return role === "owner";
}

/** Only the owner may change roles, remove members, or transfer ownership. */
export function canManageMembers(role: ListRole): boolean {
  return role === "owner";
}

/** Owners must transfer or delete the list; editors and viewers may leave. */
export function canLeaveList(role: ListRole): boolean {
  return role === "editor" || role === "viewer";
}
