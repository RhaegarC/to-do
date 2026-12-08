import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { EntraClaims } from "../../worker/auth/types";
import { ensureUser } from "../../worker/auth/users";
import { createList } from "../../worker/lists/service";
import { sortKeyBetween } from "../../shared/lists";
import {
  completeTask,
  createStep,
  createTask,
  deleteStep,
  deleteTask,
  getTaskForUser,
  listTasks,
  moveTask,
  reorderTask,
  updateStep,
  updateTask,
} from "../../worker/tasks/service";

function claims(overrides: Partial<EntraClaims> = {}): EntraClaims {
  return {
    oid: crypto.randomUUID(),
    tid: crypto.randomUUID(),
    name: "Task User",
    preferred_username: "task@example.com",
    email: "task@example.com",
    ...overrides,
  };
}

async function user(overrides: Partial<EntraClaims> = {}) {
  return (await ensureUser(env.DB, claims(overrides))).user;
}

function id(prefix: string) {
  return `${prefix}_${crypto.randomUUID()}`;
}

async function listFor(ownerId: string, name = "Tasks") {
  const result = await createList(env.DB, ownerId, { name });

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("list_create_failed");
  }

  return result.list;
}

async function taskFor(ownerId: string, listId: string, title = "Task") {
  const result = await createTask(env.DB, ownerId, listId, { title });

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("task_create_failed");
  }

  return result.task;
}

async function count(table: string, column: string, value: string) {
  const row = await env.DB.prepare(`SELECT COUNT(*) AS total FROM ${table} WHERE ${column} = ?`)
    .bind(value)
    .first<{ total: number }>();

  return row?.total ?? 0;
}

describe("task service against the real local D1 engine", () => {
  it("creates a task and round-trips every field", async () => {
    const owner = await user();
    const list = await listFor(owner.id);

    const created = await createTask(env.DB, owner.id, list.id, {
      title: "  Buy milk  ",
      notes: "<script>alert(1)</script>\nsecond line",
      dueAt: "2026-12-08T09:00:00.000Z",
      dueTimeZone: "America/New_York",
      startAt: "2026-12-08T08:00:00.000Z",
      reminderAt: "2026-12-08T08:45:00.000Z",
      importance: "high",
    });

    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }

    expect(created.task).toMatchObject({
      listId: list.id,
      title: "Buy milk",
      notes: "<script>alert(1)</script>\nsecond line",
      dueAt: "2026-12-08T09:00:00.000Z",
      dueTimeZone: "America/New_York",
      startAt: "2026-12-08T08:00:00.000Z",
      reminderAt: "2026-12-08T08:45:00.000Z",
      importance: "high",
      completedAt: null,
      completedBy: null,
      version: 1,
      sortKey: "a0",
      createdBy: owner.id,
      steps: [],
    });

    const read = await getTaskForUser(env.DB, created.task.id, owner.id);
    expect(read.ok).toBe(true);
    if (read.ok) {
      expect(read.task).toEqual(created.task);
      expect(read.role).toBe("owner");
    }

    const listed = await listTasks(env.DB, list.id, owner.id, "all");
    expect(listed.ok).toBe(true);
    if (listed.ok) {
      expect(listed.tasks).toHaveLength(1);
      expect(listed.tasks[0]?.id).toBe(created.task.id);
    }
  });

  it("updates fields, increments the version, and rejects a stale write", async () => {
    const owner = await user();
    const list = await listFor(owner.id);
    const task = await taskFor(owner.id, list.id);

    const updated = await updateTask(env.DB, owner.id, task.id, {
      expectedVersion: task.version,
      title: "  Renamed  ",
      notes: "plain note",
      dueAt: "2026-12-09T10:00:00.000Z",
      importance: "low",
    });

    expect(updated.ok).toBe(true);
    if (!updated.ok) {
      return;
    }

    expect(updated.task).toMatchObject({
      title: "Renamed",
      notes: "plain note",
      dueAt: "2026-12-09T10:00:00.000Z",
      importance: "low",
      version: 2,
    });

    const cleared = await updateTask(env.DB, owner.id, task.id, {
      expectedVersion: updated.task.version,
      dueAt: null,
    });
    expect(cleared.ok && cleared.task.dueAt).toBeNull();

    const stale = await updateTask(env.DB, owner.id, task.id, {
      expectedVersion: task.version,
      title: "Stale",
    });
    expect(stale.ok).toBe(false);
    if (!stale.ok && stale.reason === "stale") {
      expect(stale.current.title).toBe("Renamed");
    }
  });

  it("completes and reopens with list-global attribution", async () => {
    const owner = await user();
    const editor = await user({ email: "editor@example.com" });
    const viewer = await user({ email: "viewer@example.com" });
    const list = await listFor(owner.id);
    const task = await taskFor(owner.id, list.id);

    await env.DB.prepare(
      "INSERT INTO list_members (list_id, user_id, role) VALUES (?, ?, ?), (?, ?, ?)",
    )
      .bind(list.id, editor.id, "editor", list.id, viewer.id, "viewer")
      .run();

    const completed = await completeTask(env.DB, editor.id, task.id, {
      expectedVersion: task.version,
      completed: true,
    });
    expect(completed.ok).toBe(true);
    if (!completed.ok) {
      return;
    }
    expect(completed.task.completedBy).toBe(editor.id);
    expect(completed.task.completedAt).toBeTruthy();
    expect(completed.task.version).toBe(2);

    const reopened = await completeTask(env.DB, owner.id, task.id, {
      expectedVersion: completed.task.version,
      completed: false,
    });
    expect(reopened.ok).toBe(true);
    if (reopened.ok) {
      expect(reopened.task.completedAt).toBeNull();
      expect(reopened.task.completedBy).toBeNull();
      expect(reopened.task.version).toBe(3);
    }

    const viewerAttempt = await completeTask(env.DB, viewer.id, task.id, {
      expectedVersion: 3,
      completed: true,
    });
    expect(viewerAttempt).toEqual({ ok: false, reason: "forbidden" });

    const outsider = await user({ email: "outsider@example.com" });
    expect(
      await completeTask(env.DB, outsider.id, task.id, {
        expectedVersion: 3,
        completed: true,
      }),
    ).toEqual({ ok: false, reason: "not_found" });
  });

  it("creates, edits, reorders, and deletes steps", async () => {
    const owner = await user();
    const viewer = await user({ email: "viewer@example.com" });
    const list = await listFor(owner.id);
    const task = await taskFor(owner.id, list.id);

    await env.DB.prepare(
      "INSERT INTO list_members (list_id, user_id, role) VALUES (?, ?, 'viewer')",
    )
      .bind(list.id, viewer.id)
      .run();

    const first = await createStep(env.DB, owner.id, task.id, { title: "  First  " });
    const second = await createStep(env.DB, owner.id, task.id, { title: "Second" });
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) {
      return;
    }

    expect(first.step.sortKey < second.step.sortKey).toBe(true);

    const edited = await updateStep(env.DB, owner.id, first.step.id, {
      expectedVersion: first.step.version,
      title: "First edited",
      isCompleted: true,
    });
    expect(edited.ok).toBe(true);
    if (edited.ok) {
      expect(edited.step).toMatchObject({
        title: "First edited",
        isCompleted: true,
        version: 2,
      });
    }

    const reordered = await updateStep(env.DB, owner.id, second.step.id, {
      expectedVersion: second.step.version,
      sortKey: sortKeyBetween(null, first.step.sortKey),
    });
    expect(reordered.ok).toBe(true);

    const detail = await getTaskForUser(env.DB, task.id, owner.id);
    expect(detail.ok).toBe(true);
    if (detail.ok) {
      expect(detail.task.steps.map((step) => step.title)).toEqual([
        "Second",
        "First edited",
      ]);
    }

    expect(
      await updateStep(env.DB, viewer.id, first.step.id, {
        expectedVersion: 2,
        title: "Nope",
      }),
    ).toEqual({ ok: false, reason: "forbidden" });

    expect(await deleteStep(env.DB, viewer.id, first.step.id)).toEqual({
      ok: false,
      reason: "forbidden",
    });
    expect(await deleteStep(env.DB, owner.id, first.step.id)).toEqual({ ok: true });
    expect(await count("task_steps", "id", first.step.id)).toBe(0);
  });

  it("caps a task at 200 steps", async () => {
    const owner = await user();
    const list = await listFor(owner.id);
    const task = await taskFor(owner.id, list.id);
    const statements = Array.from({ length: 200 }, (_, index) =>
      env.DB.prepare(
        "INSERT INTO task_steps (id, task_id, title, sort_key) VALUES (?, ?, ?, ?)",
      ).bind(
        id(`step${index}`),
        task.id,
        `Step ${index}`,
        `a${index.toString(36).padStart(3, "0")}`,
      ),
    );

    await env.DB.batch(statements);

    expect(await createStep(env.DB, owner.id, task.id, { title: "Overflow" })).toEqual({
      ok: false,
      reason: "limit",
    });
  });

  it("reorders tasks and moves non-recurring tasks between lists with steps", async () => {
    const owner = await user();
    const firstList = await listFor(owner.id, "First");
    const secondList = await listFor(owner.id, "Second");
    const first = await taskFor(owner.id, firstList.id, "First");
    const second = await taskFor(owner.id, firstList.id, "Second");
    const third = await taskFor(owner.id, firstList.id, "Third");

    const reordered = await reorderTask(env.DB, owner.id, third.id, {
      expectedVersion: third.version,
      sortKey: sortKeyBetween(first.sortKey, second.sortKey),
    });
    expect(reordered.ok).toBe(true);

    const ordered = await listTasks(env.DB, firstList.id, owner.id, "all");
    expect(ordered.ok && ordered.tasks.map((task) => task.title)).toEqual([
      "First",
      "Third",
      "Second",
    ]);

    const step = await createStep(env.DB, owner.id, third.id, { title: "Moves too" });
    expect(step.ok).toBe(true);

    const moved = await moveTask(env.DB, owner.id, third.id, {
      expectedVersion: reordered.ok ? reordered.task.version : third.version,
      targetListId: secondList.id,
    });
    expect(moved.ok).toBe(true);
    if (moved.ok) {
      expect(moved.task.listId).toBe(secondList.id);
      expect(moved.task.steps.map((item) => item.title)).toEqual(["Moves too"]);
    }

    const sameList = await moveTask(env.DB, owner.id, third.id, {
      expectedVersion: moved.ok ? moved.task.version : 1,
      targetListId: secondList.id,
    });
    expect(sameList).toEqual({ ok: false, reason: "same_list" });

    await env.DB.prepare("UPDATE tasks SET recurrence_rule = ? WHERE id = ?")
      .bind("FREQ=DAILY", third.id)
      .run();

    expect(
      await moveTask(env.DB, owner.id, third.id, {
        expectedVersion: moved.ok ? moved.task.version : 1,
        targetListId: firstList.id,
      }),
    ).toEqual({ ok: false, reason: "recurring" });
  });

  it("requires editor access on the destination list when moving", async () => {
    const owner = await user();
    const other = await user({ email: "other@example.com" });
    const source = await listFor(owner.id, "Source");
    const target = await listFor(other.id, "Target");
    const task = await taskFor(owner.id, source.id, "Move me");

    await env.DB.prepare(
      "INSERT INTO list_members (list_id, user_id, role) VALUES (?, ?, 'viewer')",
    )
      .bind(target.id, owner.id)
      .run();

    expect(
      await moveTask(env.DB, owner.id, task.id, {
        expectedVersion: 1,
        targetListId: target.id,
      }),
    ).toEqual({ ok: false, reason: "forbidden" });

    await env.DB.prepare(
      "UPDATE list_members SET role = 'editor' WHERE list_id = ? AND user_id = ?",
    )
      .bind(target.id, owner.id)
      .run();

    const moved = await moveTask(env.DB, owner.id, task.id, {
      expectedVersion: 1,
      targetListId: target.id,
    });
    expect(moved.ok && moved.task.listId).toBe(target.id);

    const stranger = await user({ email: "stranger@example.com" });
    const inaccessible = await listFor(stranger.id, "Inaccessible");

    expect(
      await moveTask(env.DB, owner.id, task.id, {
        expectedVersion: 2,
        targetListId: inaccessible.id,
      }),
    ).toEqual({ ok: false, reason: "not_found" });
  });

  it("hard-deletes a task and its steps and linked rows", async () => {
    const owner = await user();
    const list = await listFor(owner.id);
    const task = await taskFor(owner.id, list.id);
    const step = await createStep(env.DB, owner.id, task.id, { title: "Step" });
    const linkId = id("link");

    await env.DB.prepare(
      "INSERT INTO task_linked_resources (id, task_id, url) VALUES (?, ?, ?)",
    )
      .bind(linkId, task.id, "https://example.com")
      .run();
    await env.DB.prepare("INSERT INTO my_day (user_id, task_id, day) VALUES (?, ?, ?)")
      .bind(owner.id, task.id, "2026-12-08")
      .run();

    expect(await deleteTask(env.DB, owner.id, task.id)).toEqual({ ok: true });
    expect(await count("tasks", "id", task.id)).toBe(0);
    expect(await count("task_steps", "task_id", task.id)).toBe(0);
    expect(await count("task_linked_resources", "id", linkId)).toBe(0);
    expect(await count("my_day", "task_id", task.id)).toBe(0);
    expect(step.ok).toBe(true);
  });
});
