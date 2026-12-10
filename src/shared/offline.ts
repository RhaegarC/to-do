export type OfflineTaskSnapshot = {
  id: string;
  title: string;
  notes: string;
  dueAt: string | null;
  dueTimeZone: string | null;
  startAt: string | null;
  reminderAt: string | null;
  importance: "low" | "normal" | "high";
  sortKey: string;
};

export type OfflineStepSnapshot = {
  id: string;
  title: string;
  isCompleted: boolean;
  sortKey: string;
};

export type OfflineMutation = { id: string; listId: string; queuedAt: string } & (
  | {
      kind: "create-list";
      list: { id: string; name: string; sortKey: string; isDefault?: boolean };
    }
  | { kind: "create-task"; task: OfflineTaskSnapshot }
  | {
      kind: "update-task";
      taskId: string;
      expectedVersion: number;
      changes: Partial<OfflineTaskSnapshot> & { recurrence?: unknown };
    }
  | {
      kind: "reorder-task";
      taskId: string;
      expectedVersion: number;
      sortKey: string;
    }
  | {
      kind: "complete-task";
      taskId: string;
      expectedVersion: number;
      completed: boolean;
    }
  | { kind: "delete-task"; taskId: string }
  | { kind: "create-step"; taskId: string; step: OfflineStepSnapshot }
  | {
      kind: "update-step";
      taskId: string;
      stepId: string;
      expectedVersion: number;
      changes: Partial<Omit<OfflineStepSnapshot, "id">>;
    }
  | { kind: "delete-step"; taskId: string; stepId: string }
);

export type ReplayDecision = "applied" | "retry" | "blocked" | "conflict";

export function isOfflineWritable(
  list: { memberCount: number; role: string } | null | undefined,
): boolean {
  return Boolean(list && list.role === "owner" && list.memberCount === 1);
}

export function enqueueMutation(
  queue: OfflineMutation[],
  mutation: OfflineMutation,
): OfflineMutation[] {
  return [...queue, mutation];
}

export function dequeueMutation(queue: OfflineMutation[]): OfflineMutation[] {
  return queue.slice(1);
}

export function queueStorageKey(accountKey: string, listId: string): string {
  return `todo-offline-queue:${accountKey}:${listId}`;
}

export function queueIndexKey(accountKey: string): string {
  return `todo-offline-queue-index:${accountKey}`;
}

function isCreate(kind: OfflineMutation["kind"]): boolean {
  return kind.startsWith("create-");
}

function isDelete(kind: OfflineMutation["kind"]): boolean {
  return kind.startsWith("delete-");
}

export function replayDecision(
  kind: OfflineMutation["kind"],
  status: number,
): ReplayDecision {
  if (status >= 200 && status < 300) {
    return "applied";
  }

  // A client-generated ID already existing means an earlier attempt reached the
  // server even if its response was lost. Deleting something already gone is
  // the same. Both are safe to drop from the queue.
  if (isCreate(kind) && status === 409) {
    return "applied";
  }

  if (isDelete(kind) && status === 404) {
    return "applied";
  }

  if (status === 401 || status === 408 || status === 429 || status >= 500 || status === 0) {
    return "retry";
  }

  if (status === 409) {
    return "conflict";
  }

  return "blocked";
}

export function conflictResourceKey(mutation: OfflineMutation): string | null {
  switch (mutation.kind) {
    case "update-task":
    case "reorder-task":
    case "complete-task":
      return `task:${mutation.taskId}`;
    case "update-step":
      return `step:${mutation.stepId}`;
    default:
      return null;
  }
}

export function conflictTaskId(mutation: OfflineMutation): string | null {
  switch (mutation.kind) {
    case "update-task":
    case "reorder-task":
    case "complete-task":
    case "update-step":
      return mutation.taskId;
    default:
      return null;
  }
}

export function conflictLocalDraft(
  mutation: OfflineMutation,
): Record<string, unknown> {
  switch (mutation.kind) {
    case "update-task":
      return { ...mutation.changes };
    case "update-step":
      return { ...mutation.changes };
    case "complete-task":
      return { completed: mutation.completed };
    case "reorder-task":
      return { sortKey: mutation.sortKey };
    default:
      return {};
  }
}

export function reapplyQueuedMutation(
  queue: OfflineMutation[],
  mutationId: string,
  serverVersion: number,
): OfflineMutation[] {
  const index = queue.findIndex((mutation) => mutation.id === mutationId);

  if (index < 0) {
    return queue;
  }

  const target = queue[index]!;
  const key = conflictResourceKey(target);

  if (!key || !("expectedVersion" in target)) {
    return queue;
  }

  const delta = serverVersion - target.expectedVersion;

  return queue.map((mutation, position) => {
    if (position < index) {
      return mutation;
    }

    if (position === index) {
      return { ...mutation, expectedVersion: serverVersion } as OfflineMutation;
    }

    if (
      conflictResourceKey(mutation) === key &&
      "expectedVersion" in mutation
    ) {
      return { ...mutation, expectedVersion: mutation.expectedVersion + delta } as OfflineMutation;
    }

    return mutation;
  });
}

export function discardQueuedMutation(
  queue: OfflineMutation[],
  mutationId: string,
): OfflineMutation[] {
  return queue.filter((mutation) => mutation.id !== mutationId);
}

export function replayBlockMessage(
  reason: "missing" | "shared" | "conflict" | "forbidden",
): string {
  switch (reason) {
    case "missing":
      return "This list is no longer available, so saved changes could not sync.";
    case "shared":
      return "This list is now shared, so offline changes could not sync. Open it online and try again.";
    case "conflict":
      return "A saved change conflicts with a newer server version. Review the list online.";
    case "forbidden":
      return "You no longer have permission to change this list.";
  }
}
