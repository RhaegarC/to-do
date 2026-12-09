import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { EntraClaims } from "../../worker/auth/types";
import { ensureUser } from "../../worker/auth/users";
import { createList } from "../../worker/lists/service";
import {
  completeTask,
  createStep,
  createTask,
  deleteTask,
  listTasks,
  updateTask,
} from "../../worker/tasks/service";

function claims(overrides: Partial<EntraClaims> = {}): EntraClaims {
  return {
    oid: crypto.randomUUID(),
    tid: crypto.randomUUID(),
    name: "Recurrence User",
    preferred_username: "recurrence@example.com",
    email: "recurrence@example.com",
    ...overrides,
  };
}

async function user(overrides: Partial<EntraClaims> = {}) {
  return (await ensureUser(env.DB, claims(overrides))).user;
}

async function listFor(ownerId: string) {
  const result = await createList(env.DB, ownerId, { name: "Recurring" });

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("list_create_failed");
  }

  return result.list;
}

async function recurringTask(
  ownerId: string,
  listId: string,
  options: {
    dueAt?: string;
    frequency?: "daily" | "weekly" | "monthly" | "yearly";
    end?: { type: "never" } | { type: "after"; count: number } | { type: "onDate"; date: string };
  } = {},
) {
  return createTask(env.DB, ownerId, listId, {
    title: "Recurring task",
    notes: "Repeat notes",
    dueAt: options.dueAt ?? "2026-12-07T14:00:00.000Z",
    dueTimeZone: "America/New_York",
    recurrence: {
      frequency: options.frequency ?? "daily",
      interval: 1,
      end: options.end ?? { type: "never" },
    },
  });
}

describe("recurrence against real local D1", () => {
  it("requires a due date and stores the normalized series fields", async () => {
    const owner = await user();
    const list = await listFor(owner.id);

    expect(
      await createTask(env.DB, owner.id, list.id, {
        title: "No due",
        recurrence: {
          frequency: "daily",
          interval: 1,
          end: { type: "never" },
        },
      }),
    ).toEqual({ ok: false, reason: "invalid" });

    const created = await recurringTask(owner.id, list.id);
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }

    expect(created.task).toMatchObject({
      recurrenceRule: "FREQ=DAILY;INTERVAL=1",
      recurrenceTimeZone: "America/New_York",
      seriesId: created.task.id,
      dueAt: "2026-12-07T14:00:00.000Z",
    });

    const row = await env.DB.prepare(
      "SELECT occurrence_due_at FROM tasks WHERE id = ?",
    )
      .bind(created.task.id)
      .first<{ occurrence_due_at: string }>();
    expect(row?.occurrence_due_at).toBe(created.task.dueAt);
  });

  it("spawns exactly one successor and copies steps but not attachments", async () => {
    const owner = await user();
    const list = await listFor(owner.id);
    const created = await recurringTask(owner.id, list.id);
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }

    const step = await createStep(env.DB, owner.id, created.task.id, {
      title: "Check step",
    });
    expect(step.ok).toBe(true);
    await env.DB.prepare(
      "INSERT INTO attachments (id, task_id, r2_key, file_name, content_type, size_bytes) VALUES (?, ?, ?, ?, ?, ?)",
    )
      .bind(
        crypto.randomUUID(),
        created.task.id,
        crypto.randomUUID(),
        "file.txt",
        "text/plain",
        1,
      )
      .run();

    const completed = await completeTask(env.DB, owner.id, created.task.id, {
      expectedVersion: 1,
      completed: true,
    });
    expect(completed.ok).toBe(true);

    const tasks = await listTasks(env.DB, list.id, owner.id, "all");
    expect(tasks.ok).toBe(true);
    if (!tasks.ok) {
      return;
    }

    expect(tasks.tasks).toHaveLength(2);
    const successor = tasks.tasks.find((task) => task.id !== created.task.id);
    expect(successor).toMatchObject({
      title: "Recurring task",
      notes: "Repeat notes",
      dueAt: "2026-12-08T14:00:00.000Z",
      completedAt: null,
      seriesId: created.task.id,
    });
    expect(successor?.steps.map((item) => item.title)).toEqual(["Check step"]);
    expect(successor?.steps[0]?.isCompleted).toBe(false);

    const attachments = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM attachments WHERE task_id = ?",
    )
      .bind(successor?.id)
      .first<{ total: number }>();
    expect(attachments?.total).toBe(0);

    const duplicate = await env.DB.prepare(
      "INSERT INTO tasks (id, list_id, title, sort_key, series_id, occurrence_due_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
      .bind(crypto.randomUUID(), list.id, "Duplicate", "a9", created.task.id, successor?.dueAt)
      .run()
      .then(() => "inserted")
      .catch(() => "rejected");
    expect(duplicate).toBe("rejected");
  });

  it("stops at a count end condition", async () => {
    const owner = await user();
    const list = await listFor(owner.id);
    const created = await recurringTask(owner.id, list.id, {
      end: { type: "after", count: 2 },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }

    expect(
      await completeTask(env.DB, owner.id, created.task.id, {
        expectedVersion: 1,
        completed: true,
      }),
    ).toMatchObject({ ok: true });

    const tasks = await listTasks(env.DB, list.id, owner.id, "all");
    expect(tasks.ok).toBe(true);
    if (!tasks.ok) {
      return;
    }

    const successor = tasks.tasks.find((task) => task.id !== created.task.id);
    expect(successor).toBeTruthy();
    if (!successor) {
      return;
    }

    expect(
      await completeTask(env.DB, owner.id, successor.id, {
        expectedVersion: successor.version,
        completed: true,
      }),
    ).toMatchObject({ ok: true });

    const after = await listTasks(env.DB, list.id, owner.id, "all");
    expect(after.ok && after.tasks).toHaveLength(2);
  });

  it("deletes the entire series", async () => {
    const owner = await user();
    const list = await listFor(owner.id);
    const created = await recurringTask(owner.id, list.id);
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }

    const completed = await completeTask(env.DB, owner.id, created.task.id, {
      expectedVersion: 1,
      completed: true,
    });
    expect(completed.ok).toBe(true);

    const tasks = await listTasks(env.DB, list.id, owner.id, "all");
    expect(tasks.ok && tasks.tasks).toHaveLength(2);
    if (!tasks.ok) {
      return;
    }

    const successor = tasks.tasks.find((task) => task.id !== created.task.id);
    expect(successor).toBeTruthy();
    if (!successor) {
      return;
    }

    const attachmentId = crypto.randomUUID();
    await env.DB.prepare(
      "INSERT INTO attachments (id, task_id, r2_key, file_name, content_type, size_bytes) VALUES (?, ?, ?, ?, ?, ?)",
    )
      .bind(attachmentId, successor.id, crypto.randomUUID(), "series.txt", "text/plain", 1)
      .run();

    expect(await deleteTask(env.DB, owner.id, successor.id)).toEqual({ ok: true });
    const after = await listTasks(env.DB, list.id, owner.id, "all");
    expect(after.ok && after.tasks).toHaveLength(0);

    const attachmentCount = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM attachments WHERE id = ?",
    )
      .bind(attachmentId)
      .first<{ total: number }>();
    expect(attachmentCount?.total).toBe(0);
  });

  it("uses updated series fields for the next occurrence", async () => {
    const owner = await user();
    const list = await listFor(owner.id);
    const created = await recurringTask(owner.id, list.id);
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }

    const updated = await updateTask(env.DB, owner.id, created.task.id, {
      expectedVersion: 1,
      title: "Updated series",
      recurrence: {
        frequency: "daily",
        interval: 2,
        end: { type: "never" },
      },
    });
    expect(updated.ok).toBe(true);
    if (!updated.ok) {
      return;
    }

    const completed = await completeTask(env.DB, owner.id, created.task.id, {
      expectedVersion: updated.task.version,
      completed: true,
    });
    expect(completed.ok).toBe(true);

    const tasks = await listTasks(env.DB, list.id, owner.id, "all");
    expect(tasks.ok).toBe(true);
    if (!tasks.ok) {
      return;
    }

    const successor = tasks.tasks.find((task) => task.id !== created.task.id);
    expect(successor).toMatchObject({
      title: "Updated series",
      recurrenceRule: "FREQ=DAILY;INTERVAL=2",
      dueAt: "2026-12-09T14:00:00.000Z",
    });
  });
});
