import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { EntraClaims } from "../../worker/auth/types";
import { createApp } from "../../worker/app";

type List = { id: string };
type Task = {
  id: string;
  title: string;
  dueAt: string | null;
  recurrenceRule: string | null;
  seriesId: string | null;
  version: number;
  steps: Array<{ title: string; isCompleted: boolean }>;
};

function identity(overrides: Partial<EntraClaims> = {}): EntraClaims {
  return {
    oid: crypto.randomUUID(),
    tid: crypto.randomUUID(),
    name: "Recurrence Host User",
    preferred_username: "recurrence-host@example.com",
    email: "recurrence-host@example.com",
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

async function createList(claims: EntraClaims): Promise<List> {
  const response = await request(claims, "/api/v1/lists", {
    method: "POST",
    body: JSON.stringify({ name: "Recurring list" }),
  });
  const body = (await response.json()) as { list: List };
  expect(response.status).toBe(201);

  return body.list;
}

async function createRecurring(claims: EntraClaims, listId: string) {
  const response = await request(claims, `/api/v1/lists/${listId}/tasks`, {
    method: "POST",
    body: JSON.stringify({
      title: "Daily task",
      dueAt: "2026-12-07T14:00:00.000Z",
      dueTimeZone: "America/New_York",
      recurrence: {
        frequency: "daily",
        interval: 1,
        end: { type: "never" },
      },
    }),
  });
  const body = (await response.json()) as { task: Task };
  expect(response.status).toBe(201);

  return body.task;
}

async function tasks(claims: EntraClaims, listId: string): Promise<Task[]> {
  const response = await request(claims, `/api/v1/lists/${listId}/tasks`);
  expect(response.status).toBe(200);
  const body = (await response.json()) as { tasks: Task[] };

  return body.tasks;
}

describe("recurrence API", () => {
  it("creates, completes, copies steps, and deletes the whole series", async () => {
    const owner = identity();
    const list = await createList(owner);
    const created = await createRecurring(owner, list.id);

    expect(created.recurrenceRule).toBe("FREQ=DAILY;INTERVAL=1");
    expect(created.seriesId).toBe(created.id);

    const step = await request(owner, `/api/v1/tasks/${created.id}/steps`, {
      method: "POST",
      body: JSON.stringify({ title: "Step" }),
    });
    expect(step.status).toBe(201);

    const completed = await request(owner, `/api/v1/tasks/${created.id}/complete`, {
      method: "POST",
      body: JSON.stringify({ expectedVersion: 1, completed: true }),
    });
    expect(completed.status).toBe(200);

    const after = await tasks(owner, list.id);
    expect(after).toHaveLength(2);
    const successor = after.find((task) => task.id !== created.id);
    expect(successor).toMatchObject({
      title: "Daily task",
      dueAt: "2026-12-08T14:00:00.000Z",
      seriesId: created.id,
    });
    expect(successor?.steps).toEqual([
      expect.objectContaining({ title: "Step", isCompleted: false }),
    ]);

    const removed = await request(owner, `/api/v1/tasks/${successor?.id}`, {
      method: "DELETE",
    });
    expect(removed.status).toBe(204);
    expect(await tasks(owner, list.id)).toHaveLength(0);
  });

  it("rejects recurrence without a due date and hides tasks from non-members", async () => {
    const owner = identity();
    const outsider = identity({ email: "outsider@example.com" });
    const list = await createList(owner);

    const noDue = await request(owner, `/api/v1/lists/${list.id}/tasks`, {
      method: "POST",
      body: JSON.stringify({
        title: "No due",
        recurrence: { frequency: "daily", interval: 1, end: { type: "never" } },
      }),
    });
    expect(noDue.status).toBe(422);

    const created = await createRecurring(owner, list.id);
    expect((await request(outsider, `/api/v1/tasks/${created.id}`)).status).toBe(404);

    const anonymous = await createApp().request(
      `/api/v1/lists/${list.id}/tasks`,
      { method: "POST", body: JSON.stringify({ title: "Nope" }) },
      env,
    );
    expect(anonymous.status).toBe(401);
  });

  it("updates the rule and applies it to the next occurrence", async () => {
    const owner = identity();
    const list = await createList(owner);
    const created = await createRecurring(owner, list.id);

    const updated = await request(owner, `/api/v1/tasks/${created.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        expectedVersion: 1,
        title: "Every other day",
        recurrence: {
          frequency: "daily",
          interval: 2,
          end: { type: "never" },
        },
      }),
    });
    const updatedBody = (await updated.json()) as { task: Task };
    expect(updated.status).toBe(200);
    expect(updatedBody.task.recurrenceRule).toBe("FREQ=DAILY;INTERVAL=2");

    const completed = await request(owner, `/api/v1/tasks/${created.id}/complete`, {
      method: "POST",
      body: JSON.stringify({ expectedVersion: 2, completed: true }),
    });
    expect(completed.status).toBe(200);

    const after = await tasks(owner, list.id);
    const successor = after.find((task) => task.id !== created.id);
    expect(successor).toMatchObject({
      dueAt: "2026-12-09T14:00:00.000Z",
      title: "Every other day",
    });
  });
});
