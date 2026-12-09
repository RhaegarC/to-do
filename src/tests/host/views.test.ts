import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { EntraClaims } from "../../worker/auth/types";
import { ensureUser } from "../../worker/auth/users";
import { createApp } from "../../worker/app";

type Task = { id: string; title: string; version: number };
type List = { id: string; name: string };
type ViewBody = {
  view: string;
  groups: Array<{ key: string; label: string; tasks: Task[] }>;
  nextCursor: string | null;
};

function identity(overrides: Partial<EntraClaims> = {}): EntraClaims {
  return {
    oid: crypto.randomUUID(),
    tid: crypto.randomUUID(),
    name: "View Host User",
    preferred_username: "view-host@example.com",
    email: "view-host@example.com",
    ...overrides,
  };
}

function appFor(claims: EntraClaims) {
  return createApp({ verifyToken: async () => claims });
}

async function request(
  claims: EntraClaims,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("Authorization", "Bearer test-token");
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  return appFor(claims).request(path, { ...init, headers }, env);
}

async function createList(claims: EntraClaims, name: string): Promise<List> {
  const response = await request(claims, "/api/v1/lists", {
    method: "POST",
    body: JSON.stringify({ name }),
  });
  const body = (await response.json()) as { list: List };
  expect(response.status).toBe(201);

  return body.list;
}

async function createTask(
  claims: EntraClaims,
  listId: string,
  body: Record<string, unknown> = { title: "Task" },
): Promise<Task> {
  const response = await request(claims, `/api/v1/lists/${listId}/tasks`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  const parsed = (await response.json()) as { task: Task };
  expect(response.status).toBe(201);

  return parsed.task;
}

async function view(claims: EntraClaims, name: string, query = ""): Promise<ViewBody> {
  const response = await request(claims, `/api/v1/views/${name}${query}`);
  expect(response.status).toBe(200);

  return (await response.json()) as ViewBody;
}

function tasks(body: ViewBody): Task[] {
  return body.groups.flatMap((group) => group.tasks);
}

describe("smart views API", () => {
  it("denies anonymous access to every view", async () => {
    for (const name of ["my-day", "planned", "important", "tasks", "completed"]) {
      const response = await createApp().request(`/api/v1/views/${name}`, undefined, env);
      expect(response.status).toBe(401);
    }
  });

  it("keeps My Day idempotent and private, and lets a member add their own", async () => {
    const owner = identity();
    const memberClaims = identity({ email: "member@example.com" });
    const ownerList = await createList(owner, "Owner list");
    const ownerTask = await createTask(owner, ownerList.id, { title: "Owner task" });

    const added = await request(owner, `/api/v1/tasks/${ownerTask.id}/my-day`, {
      method: "POST",
    });
    expect(added.status).toBe(204);
    const again = await request(owner, `/api/v1/tasks/${ownerTask.id}/my-day`, {
      method: "POST",
    });
    expect(again.status).toBe(204);

    const ownerDay = await view(owner, "my-day");
    expect(tasks(ownerDay).map((task) => task.id)).toEqual([ownerTask.id]);

    const member = (await ensureUser(env.DB, memberClaims)).user;
    await env.DB.prepare(
      "INSERT INTO list_members (list_id, user_id, role) VALUES (?, ?, 'editor')",
    )
      .bind(ownerList.id, member.id)
      .run();

    const memberAdd = await request(
      memberClaims,
      `/api/v1/tasks/${ownerTask.id}/my-day`,
      { method: "POST" },
    );
    expect(memberAdd.status).toBe(204);

    const memberDay = await view(memberClaims, "my-day");
    expect(tasks(memberDay).map((task) => task.id)).toEqual([ownerTask.id]);

    const removed = await request(owner, `/api/v1/tasks/${ownerTask.id}/my-day`, {
      method: "DELETE",
    });
    expect(removed.status).toBe(204);
    expect(tasks(await view(owner, "my-day"))).toHaveLength(0);
  });

  it("scopes planned, important, tasks, and completed, and paginates completed", async () => {
    const owner = identity();
    const other = identity({ email: "other@example.com" });
    const ownerList = await createList(owner, "Owner list");
    const otherList = await createList(other, "Other list");

    const overdue = await createTask(owner, ownerList.id, {
      title: "Overdue",
      dueAt: "2026-12-01T12:00:00.000Z",
    });
    const important = await createTask(owner, ownerList.id, {
      title: "Important",
      importance: "high",
    });
    const otherTask = await createTask(other, otherList.id, { title: "Other" });
    const completed = await createTask(owner, ownerList.id, { title: "Completed" });

    await env.DB.prepare("UPDATE tasks SET completed_at = ? WHERE id = ?")
      .bind("2026-12-08T12:00:00.000Z", completed.id)
      .run();

    const planned = await view(owner, "planned");
    expect(tasks(planned).map((task) => task.id)).toContain(overdue.id);
    expect(tasks(planned).map((task) => task.id)).not.toContain(otherTask.id);
    expect(planned.groups[0]?.label).toBe("Overdue");

    const importantView = await view(owner, "important");
    expect(tasks(importantView).map((task) => task.id)).toEqual([important.id]);

    const tasksView = await view(owner, "tasks");
    expect(tasksView.groups.map((group) => group.label)).toEqual(["Owner list"]);
    expect(tasks(tasksView).map((task) => task.id)).toEqual([overdue.id, important.id]);

    const otherTasks = await view(other, "tasks");
    expect(tasks(otherTasks).map((task) => task.id)).toEqual([otherTask.id]);

    const first = await view(owner, "completed", "?limit=1");
    expect(tasks(first).map((task) => task.id)).toEqual([completed.id]);
    expect(first.nextCursor).toBeNull();
  });
});
