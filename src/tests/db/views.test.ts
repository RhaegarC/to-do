import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { EntraClaims } from "../../worker/auth/types";
import { ensureUser } from "../../worker/auth/users";
import { createList } from "../../worker/lists/service";
import { createTask } from "../../worker/tasks/service";
import {
  addToMyDay,
  getView,
  purgeMyDayBefore,
  removeFromMyDay,
} from "../../worker/views/service";
import {
  addDaysToDateKey,
  dateKeyInTimeZone,
  todayInTimeZone,
} from "../../shared/views";

function claims(overrides: Partial<EntraClaims> = {}): EntraClaims {
  return {
    oid: crypto.randomUUID(),
    tid: crypto.randomUUID(),
    name: "View User",
    preferred_username: "views@example.com",
    email: "views@example.com",
    ...overrides,
  };
}

async function user(overrides: Partial<EntraClaims> = {}) {
  return (await ensureUser(env.DB, claims(overrides))).user;
}

async function listFor(ownerId: string, name: string) {
  const result = await createList(env.DB, ownerId, { name });

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("list_create_failed");
  }

  return result.list;
}

async function taskFor(
  ownerId: string,
  listId: string,
  title: string,
  dueAt?: string,
  importance: "low" | "normal" | "high" = "normal",
) {
  const result = await createTask(env.DB, ownerId, listId, {
    title,
    dueAt: dueAt ?? null,
    importance,
  });

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("task_create_failed");
  }

  return result.task;
}

async function completeAt(taskId: string, completedAt: string) {
  await env.DB.prepare(
    "UPDATE tasks SET completed_at = ?, completed_by = (SELECT owner_user_id FROM lists WHERE id = tasks.list_id) WHERE id = ?",
  )
    .bind(completedAt, taskId)
    .run();
}

function dateAt(offset: number, time = "12:00:00.000Z") {
  return `${addDaysToDateKey(todayInTimeZone("UTC"), offset)}T${time}`;
}

function allTasks(
  result: Awaited<ReturnType<typeof getView>>,
) {
  if (!result.ok) {
    return [];
  }

  return result.groups.flatMap((group) => group.tasks);
}

describe("smart views against real local D1", () => {
  it("groups planned tasks with overdue first and excludes completed tasks", async () => {
    const owner = await user();
    const list = await listFor(owner.id, "Planned");
    const overdue = await taskFor(owner.id, list.id, "Overdue", dateAt(-2));
    const today = await taskFor(owner.id, list.id, "Today", dateAt(0));
    const tomorrow = await taskFor(owner.id, list.id, "Tomorrow", dateAt(1));
    const noDue = await taskFor(owner.id, list.id, "No due");
    const completed = await taskFor(owner.id, list.id, "Completed", dateAt(2));
    await completeAt(completed.id, new Date().toISOString());

    const result = await getView(env.DB, owner.id, "planned");
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }

    expect(result.groups.map((group) => group.key)).toEqual([
      "overdue",
      todayInTimeZone("UTC"),
      addDaysToDateKey(todayInTimeZone("UTC"), 1),
    ]);
    expect(result.groups[0]?.label).toBe("Overdue");
    expect(result.groups[0]?.tasks.map((task) => task.id)).toEqual([overdue.id]);
    expect(result.groups[1]?.tasks.map((task) => task.id)).toEqual([today.id]);
    expect(result.groups[2]?.tasks.map((task) => task.id)).toEqual([tomorrow.id]);
    expect(allTasks(result).some((task) => task.id === noDue.id)).toBe(false);
    expect(allTasks(result).some((task) => task.id === completed.id)).toBe(false);
  });

  it("filters important, tasks, completed, and groups tasks by list", async () => {
    const owner = await user();
    const work = await listFor(owner.id, "Work");
    const home = await listFor(owner.id, "Home");
    const high = await taskFor(owner.id, work.id, "High", undefined, "high");
    const normal = await taskFor(owner.id, work.id, "Normal");
    const homeTask = await taskFor(owner.id, home.id, "Home task");
    const completed = await taskFor(owner.id, home.id, "Completed", undefined, "high");
    await completeAt(completed.id, new Date().toISOString());

    const important = await getView(env.DB, owner.id, "important");
    expect(important.ok && allTasks(important).map((task) => task.id)).toEqual([high.id]);

    const tasks = await getView(env.DB, owner.id, "tasks");
    expect(tasks.ok).toBe(true);
    if (tasks.ok) {
      expect(tasks.groups.map((group) => group.label)).toEqual(["Work", "Home"]);
      expect(tasks.groups.flatMap((group) => group.tasks).map((task) => task.id)).toEqual([
        high.id,
        normal.id,
        homeTask.id,
      ]);
      expect(tasks.groups[0]?.tasks[0]?.listName).toBe("Work");
    }

    const completedView = await getView(env.DB, owner.id, "completed");
    expect(completedView.ok && allTasks(completedView).map((task) => task.id)).toEqual([
      completed.id,
    ]);
  });

  it("keeps My Day private, idempotent, and scoped to today", async () => {
    const owner = await user();
    const other = await user({ email: "other@example.com" });
    const list = await listFor(owner.id, "My Day");
    const task = await taskFor(owner.id, list.id, "Mine");
    const otherList = await listFor(other.id, "Other");
    const otherTask = await taskFor(other.id, otherList.id, "Other task");

    expect(await addToMyDay(env.DB, owner.id, task.id)).toEqual({ ok: true });
    expect(await addToMyDay(env.DB, owner.id, task.id)).toEqual({ ok: true });
    expect(await addToMyDay(env.DB, other.id, otherTask.id)).toEqual({ ok: true });

    const mine = await getView(env.DB, owner.id, "my-day");
    expect(mine.ok && allTasks(mine).map((item) => item.id)).toEqual([task.id]);

    const theirs = await getView(env.DB, other.id, "my-day");
    expect(theirs.ok && allTasks(theirs).map((item) => item.id)).toEqual([otherTask.id]);

    const rows = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM my_day WHERE user_id = ? AND task_id = ?",
    )
      .bind(owner.id, task.id)
      .first<{ total: number }>();
    expect(rows?.total).toBe(1);

    expect(await removeFromMyDay(env.DB, owner.id, task.id)).toEqual({ ok: true });
    expect(await getView(env.DB, owner.id, "my-day")).toMatchObject({ ok: true, groups: [] });
  });

  it("lets a member add their own My Day but never sees another user's view", async () => {
    const owner = await user();
    const member = await user({ email: "member@example.com" });
    const list = await listFor(owner.id, "Shared");
    const task = await taskFor(owner.id, list.id, "Visible");
    await env.DB.prepare(
      "INSERT INTO list_members (list_id, user_id, role) VALUES (?, ?, 'editor')",
    )
      .bind(list.id, member.id)
      .run();

    expect(await addToMyDay(env.DB, member.id, task.id)).toEqual({ ok: true });

    const memberDay = await getView(env.DB, member.id, "my-day");
    expect(memberDay.ok && allTasks(memberDay).map((item) => item.id)).toEqual([task.id]);

    const ownerDay = await getView(env.DB, owner.id, "my-day");
    expect(ownerDay.ok && allTasks(ownerDay)).toHaveLength(0);
  });

  it("paginates completed tasks newest-first with an opaque cursor", async () => {
    const owner = await user();
    const list = await listFor(owner.id, "Completed");
    const first = await taskFor(owner.id, list.id, "First");
    const second = await taskFor(owner.id, list.id, "Second");
    const third = await taskFor(owner.id, list.id, "Third");
    await completeAt(first.id, "2026-12-08T10:00:00.000Z");
    await completeAt(second.id, "2026-12-08T11:00:00.000Z");
    await completeAt(third.id, "2026-12-08T12:00:00.000Z");

    const pageOne = await getView(env.DB, owner.id, "completed", { limit: 2 });
    expect(pageOne.ok).toBe(true);
    if (!pageOne.ok) {
      return;
    }

    expect(allTasks(pageOne).map((task) => task.id)).toEqual([third.id, second.id]);
    expect(pageOne.nextCursor).toBeTruthy();

    const pageTwo = await getView(env.DB, owner.id, "completed", {
      limit: 2,
      cursor: pageOne.nextCursor,
    });
    expect(pageTwo.ok).toBe(true);
    if (pageTwo.ok) {
      expect(allTasks(pageTwo).map((task) => task.id)).toEqual([first.id]);
      expect(pageTwo.nextCursor).toBeNull();
    }
  });

  it("purges My Day rows older than the retention cutoff", async () => {
    const owner = await user();
    const list = await listFor(owner.id, "Retention");
    const task = await taskFor(owner.id, list.id, "Old");

    await env.DB.prepare(
      "INSERT INTO my_day (user_id, task_id, day) VALUES (?, ?, ?)",
    )
      .bind(owner.id, task.id, addDaysToDateKey(todayInTimeZone("UTC"), -31))
      .run();

    expect(
      await purgeMyDayBefore(env.DB, addDaysToDateKey(todayInTimeZone("UTC"), -30)),
    ).toBe(1);

    const row = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM my_day WHERE user_id = ? AND task_id = ?",
    )
      .bind(owner.id, task.id)
      .first<{ total: number }>();
    expect(row?.total).toBe(0);
  });

  it("uses the task's due date in the user's timezone for planned groups", async () => {
    const owner = await user();
    await env.DB.prepare("UPDATE user_settings SET time_zone = ? WHERE user_id = ?")
      .bind("America/Los_Angeles", owner.id)
      .run();
    const list = await listFor(owner.id, "Timezone");
    const task = await taskFor(owner.id, list.id, "Late UTC");
    await env.DB.prepare("UPDATE tasks SET due_at = ? WHERE id = ?")
      .bind("2027-01-15T02:30:00.000Z", task.id)
      .run();

    const result = await getView(env.DB, owner.id, "planned");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.groups[0]?.key).toBe("2027-01-14");
      expect(result.groups[0]?.tasks[0]?.id).toBe(task.id);
    }
    expect(dateKeyInTimeZone("2027-01-15T02:30:00.000Z", "America/Los_Angeles")).toBe(
      "2027-01-14",
    );
  });
});
