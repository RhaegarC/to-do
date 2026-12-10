import { describe, expect, it } from "vitest";
import {
  conflictLocalDraft,
  conflictResourceKey,
  dequeueMutation,
  discardQueuedMutation,
  enqueueMutation,
  isOfflineWritable,
  queueIndexKey,
  queueStorageKey,
  reapplyQueuedMutation,
  replayDecision,
  replayBlockMessage,
  type OfflineMutation,
} from "../../shared/offline";

function mutation(kind: OfflineMutation["kind"], id: string = kind): OfflineMutation {
  const base = { id, listId: "list-1", queuedAt: "2026-12-10T00:00:00.000Z" };

  switch (kind) {
    case "create-list":
      return { ...base, kind, list: { id: "list-2", name: "New", sortKey: "a0" } };
    case "create-task":
      return {
        ...base,
        kind,
        task: {
          id: "task-1",
          title: "Task",
          notes: "",
          dueAt: null,
          dueTimeZone: null,
          startAt: null,
          reminderAt: null,
          importance: "normal",
          sortKey: "a0",
        },
      };
    case "update-task":
      return { ...base, kind, taskId: "task-1", expectedVersion: 1, changes: { title: "New" } };

    case "reorder-task":
      return { ...base, kind, taskId: "task-1", expectedVersion: 1, sortKey: "a0" };
    case "complete-task":
      return { ...base, kind, taskId: "task-1", expectedVersion: 1, completed: true };
    case "delete-task":
      return { ...base, kind, taskId: "task-1" };
    case "create-step":
      return {
        ...base,
        kind,
        taskId: "task-1",
        step: { id: "step-1", title: "Step", isCompleted: false, sortKey: "a0" },
      };
    case "update-step":
      return {
        ...base,
        kind,
        taskId: "task-1",
        stepId: "step-1",
        expectedVersion: 1,
        changes: { title: "New" },
      };
    case "delete-step":
      return { ...base, kind, taskId: "task-1", stepId: "step-1" };
  }
}

describe("offline mutation queue", () => {
  it("only allows lists with exactly one member and the owner role", () => {
    expect(isOfflineWritable({ memberCount: 1, role: "owner" })).toBe(true);
    expect(isOfflineWritable({ memberCount: 2, role: "owner" })).toBe(false);
    expect(isOfflineWritable({ memberCount: 1, role: "editor" })).toBe(false);
    expect(isOfflineWritable(null)).toBe(false);
  });

  it("appends in order and drops from the head", () => {
    const first = mutation("update-task", "one");
    const second = mutation("complete-task", "two");
    const queue = enqueueMutation(enqueueMutation([], first), second);

    expect(queue.map((item) => item.id)).toEqual(["one", "two"]);
    expect(dequeueMutation(queue).map((item) => item.id)).toEqual(["two"]);
    expect(dequeueMutation([])).toEqual([]);
  });

  it("keeps queue keys stable per account and list", () => {
    expect(queueStorageKey("account", "list-1")).toBe(
      "todo-offline-queue:account:list-1",
    );
    expect(queueStorageKey("account", "list-1")).toBe(
      queueStorageKey("account", "list-1"),
    );
    expect(queueIndexKey("account")).toBe("todo-offline-queue-index:account");
  });

  it("treats lost create/delete responses as already applied", () => {
    expect(replayDecision("create-task", 409)).toBe("applied");
    expect(replayDecision("create-step", 409)).toBe("applied");
    expect(replayDecision("delete-task", 404)).toBe("applied");
    expect(replayDecision("delete-step", 404)).toBe("applied");
  });

  it("retries transient failures and blocks permanent ones", () => {
    expect(replayDecision("update-task", 0)).toBe("retry");
    expect(replayDecision("update-task", 401)).toBe("retry");
    expect(replayDecision("update-task", 429)).toBe("retry");
    expect(replayDecision("update-task", 503)).toBe("retry");
    expect(replayDecision("update-task", 409)).toBe("conflict");
    expect(replayDecision("update-task", 403)).toBe("blocked");
    expect(replayDecision("update-task", 404)).toBe("blocked");
    expect(replayDecision("create-task", 400)).toBe("blocked");
  });

  it("builds conflict drafts and reapplies against the current server version", () => {
    const first = mutation("update-task", "one");
    const second = mutation("update-task", "two");
    const other = mutation("complete-task", "other");
    const queue = reapplyQueuedMutation([first, second, other], "one", 4);

    expect(conflictResourceKey(first)).toBe("task:task-1");
    expect(conflictLocalDraft(first)).toEqual({ title: "New" });
    expect(queue[0]).toMatchObject({ expectedVersion: 4 });
    expect(queue[1]).toMatchObject({ expectedVersion: 4 });
    expect(queue[2]).toMatchObject({ expectedVersion: 4 });
    expect(discardQueuedMutation(queue, "two").map((item) => item.id)).toEqual([
      "one",
      "other",
    ]);
  });

  it("provides actionable block messages", () => {
    expect(replayBlockMessage("shared")).toContain("now shared");
    expect(replayBlockMessage("missing")).toContain("no longer available");
    expect(replayBlockMessage("conflict")).toContain("newer server version");
    expect(replayBlockMessage("forbidden")).toContain("permission");
  });

  it("covers every mutation kind in the queue type", () => {
    const kinds: OfflineMutation["kind"][] = [
      "create-list",
      "create-task",
      "update-task",
      "reorder-task",
      "complete-task",
      "delete-task",
      "create-step",
      "update-step",
      "delete-step",
    ];

    for (const kind of kinds) {
      expect(mutation(kind).kind).toBe(kind);
    }
  });
});
