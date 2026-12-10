import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OfflineMutation } from "../../shared/offline";

const memory = vi.hoisted(() => new Map<string, unknown>());

vi.mock("idb-keyval", () => ({
  get: async (key: string) => memory.get(key),
  set: async (key: string, value: unknown) => {
    memory.set(key, value);
  },
}));

import {
  acquireOfflineDrainLock,
  appendOfflineMutation,
  offlineQueueCount,
  purgeOfflineList,
  queuedListIds,
  readOfflineQueue,
  releaseOfflineDrainLock,
  replayOfflineQueue,
} from "../../page/src/offlineQueue";

function update(id: string): OfflineMutation {
  return {
    id,
    listId: "list-1",
    queuedAt: "2026-12-10T00:00:00.000Z",
    kind: "update-task",
    taskId: "task-1",
    expectedVersion: Number(id),
    changes: { title: `Title ${id}` },
  };
}

describe("offline queue storage and replay", () => {
  beforeEach(() => {
    memory.clear();
  });

  it("stores the queue per list and indexes the list", async () => {
    await appendOfflineMutation("account", update("1"));
    await appendOfflineMutation("account", update("2"));

    expect(await offlineQueueCount("account", "list-1")).toBe(2);
    expect(await queuedListIds("account")).toEqual(["list-1"]);
    expect((await readOfflineQueue("account", "list-1")).map((item) => item.id)).toEqual([
      "1",
      "2",
    ]);
  });

  it("replays in order and keeps the blocked operation and its successors", async () => {
    await appendOfflineMutation("account", update("1"));
    await appendOfflineMutation("account", update("2"));
    await appendOfflineMutation("account", update("3"));
    const seen: string[] = [];

    const blocked = await replayOfflineQueue("account", "list-1", async (mutation) => {
      seen.push(mutation.id);

      if (mutation.id === "2") {
        throw { status: 409 };
      }
    });

    expect(seen).toEqual(["1", "2"]);
    expect(blocked).toMatchObject({ status: "blocked", applied: 1 });
    expect((await readOfflineQueue("account", "list-1")).map((item) => item.id)).toEqual([
      "2",
      "3",
    ]);

    const resumed = await replayOfflineQueue("account", "list-1", async (mutation) => {
      seen.push(mutation.id);
    });
    expect(resumed).toEqual({ status: "done", applied: 2 });
    expect(seen).toEqual(["1", "2", "2", "3"]);
    expect(await offlineQueueCount("account", "list-1")).toBe(0);
    expect(await queuedListIds("account")).toEqual([]);
  });

  it("keeps the queue on transient failure and drops idempotent creates", async () => {
    await appendOfflineMutation("account", {
      id: "create",
      listId: "list-1",
      queuedAt: "2026-12-10T00:00:00.000Z",
      kind: "create-task",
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
    });

    const retry = await replayOfflineQueue("account", "list-1", async () => {
      throw new Error("network");
    });
    expect(retry).toMatchObject({ status: "retry", applied: 0 });
    expect(await offlineQueueCount("account", "list-1")).toBe(1);

    const applied = await replayOfflineQueue("account", "list-1", async () => {
      throw { status: 409 };
    });
    expect(applied).toEqual({ status: "done", applied: 1 });
    expect(await offlineQueueCount("account", "list-1")).toBe(0);
  });

  it("purges one list's queued data without touching another", async () => {
    await appendOfflineMutation("account", update("1"));
    await appendOfflineMutation("account", {
      ...update("2"),
      listId: "list-2",
    });

    expect((await queuedListIds("account")).sort()).toEqual(["list-1", "list-2"]);
    await purgeOfflineList("account", "list-1");
    expect(await readOfflineQueue("account", "list-1")).toEqual([]);
    expect(await queuedListIds("account")).toEqual(["list-2"]);
    expect(await offlineQueueCount("account", "list-2")).toBe(1);
  });

  it("holds one drain lock at a time", async () => {
    expect(await acquireOfflineDrainLock("account", "page")).toBe(true);
    expect(await acquireOfflineDrainLock("account", "service-worker")).toBe(false);
    await releaseOfflineDrainLock("account", "page");
    expect(await acquireOfflineDrainLock("account", "service-worker")).toBe(true);
    await releaseOfflineDrainLock("account", "service-worker");
  });
});
