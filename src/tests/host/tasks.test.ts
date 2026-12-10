import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { EntraClaims } from "../../worker/auth/types";
import { ensureUser } from "../../worker/auth/users";
import { createApp } from "../../worker/app";
import { sortKeyBetween } from "../../shared/lists";

type ErrorBody = {
  error: { code: string; message: string; details: unknown; requestId: string };
};

type Step = {
  id: string;
  taskId: string;
  title: string;
  isCompleted: boolean;
  sortKey: string;
  version: number;
};

type Task = {
  id: string;
  listId: string;
  title: string;
  notes: string;
  dueAt: string | null;
  dueTimeZone: string | null;
  startAt: string | null;
  reminderAt: string | null;
  importance: "low" | "normal" | "high";
  completedAt: string | null;
  completedBy: string | null;
  version: number;
  sortKey: string;
  steps: Step[];
};

type TaskBody = { task: Task };
type TasksBody = { tasks: Task[] };
type StepBody = { step: Step };
type ListBody = { list: { id: string; name: string } };

function identity(overrides: Partial<EntraClaims> = {}): EntraClaims {
  return {
    oid: crypto.randomUUID(),
    tid: crypto.randomUUID(),
    name: "Task Host User",
    preferred_username: "tasks@example.com",
    email: "tasks@example.com",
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

async function createApiList(claims: EntraClaims, name: string): Promise<ListBody["list"]> {
  const response = await request(claims, "/api/v1/lists", {
    method: "POST",
    body: JSON.stringify({ name }),
  });
  const body = (await response.json()) as ListBody;
  expect(response.status).toBe(201);

  return body.list;
}

async function createApiTask(
  claims: EntraClaims,
  listId: string,
  body: Record<string, unknown> = { title: "Task" },
): Promise<Task> {
  const response = await request(claims, `/api/v1/lists/${listId}/tasks`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  const parsed = (await response.json()) as TaskBody;
  expect(response.status).toBe(201);

  return parsed.task;
}

describe("task API", () => {
  it("does not duplicate a replayed client-generated task or step id", async () => {
    const owner = identity();
    const list = await createApiList(owner, "Idempotent");
    const taskId = crypto.randomUUID();
    const first = await createApiTask(owner, list.id, { id: taskId, title: "Once" });
    const replay = await request(owner, `/api/v1/lists/${list.id}/tasks`, {
      method: "POST",
      body: JSON.stringify({ id: taskId, title: "Once" }),
    });
    expect(replay.status).toBe(409);

    const count = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM tasks WHERE id = ?",
    )
      .bind(taskId)
      .first<{ total: number }>();
    expect(count).toEqual({ total: 1 });

    const stepId = crypto.randomUUID();
    const created = await request(owner, `/api/v1/tasks/${first.id}/steps`, {
      method: "POST",
      body: JSON.stringify({ id: stepId, title: "Step" }),
    });
    expect(created.status).toBe(201);
    const stepReplay = await request(owner, `/api/v1/tasks/${first.id}/steps`, {
      method: "POST",
      body: JSON.stringify({ id: stepId, title: "Step" }),
    });
    expect(stepReplay.status).toBe(409);
    const steps = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM task_steps WHERE id = ?",
    )
      .bind(stepId)
      .first<{ total: number }>();
    expect(steps).toEqual({ total: 1 });
  });

  it("creates, reads, updates, completes, reorders, moves, and deletes a task", async () => {
    const owner = identity();
    const firstList = await createApiList(owner, "First");
    const secondList = await createApiList(owner, "Second");

    const created = await createApiTask(owner, firstList.id, {
      title: "  Prepare roadmap  ",
      notes: "<script>alert(1)</script>\nline two",
      dueAt: "2026-12-09T09:00:00.000Z",
      dueTimeZone: "America/New_York",
      startAt: "2026-12-08T09:00:00.000Z",
      reminderAt: "2026-12-09T08:45:00.000Z",
      importance: "high",
    });

    expect(created).toMatchObject({
      title: "Prepare roadmap",
      notes: "<script>alert(1)</script>\nline two",
      dueAt: "2026-12-09T09:00:00.000Z",
      dueTimeZone: "America/New_York",
      importance: "high",
      version: 1,
      steps: [],
    });

    const read = await request(owner, `/api/v1/tasks/${created.id}`);
    const readBody = (await read.json()) as TaskBody;
    expect(read.status).toBe(200);
    expect(readBody.task).toEqual(created);

    const listed = await request(owner, `/api/v1/lists/${firstList.id}/tasks?view=all`);
    const listedBody = (await listed.json()) as TasksBody;
    expect(listed.status).toBe(200);
    expect(listedBody.tasks.map((task) => task.id)).toEqual([created.id]);

    const updated = await request(owner, `/api/v1/tasks/${created.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        expectedVersion: 1,
        title: "Prepare roadmap v2",
        notes: "plain note",
        importance: "low",
        dueAt: null,
      }),
    });
    const updatedBody = (await updated.json()) as TaskBody;
    expect(updated.status).toBe(200);
    expect(updatedBody.task).toMatchObject({
      title: "Prepare roadmap v2",
      notes: "plain note",
      importance: "low",
      dueAt: null,
      version: 2,
    });

    const completed = await request(owner, `/api/v1/tasks/${created.id}/complete`, {
      method: "POST",
      body: JSON.stringify({ expectedVersion: 2, completed: true }),
    });
    const completedBody = (await completed.json()) as TaskBody;
    expect(completed.status).toBe(200);
    expect(completedBody.task.completedAt).toBeTruthy();
    expect(completedBody.task.completedBy).toBeTruthy();

    const reopened = await request(owner, `/api/v1/tasks/${created.id}/complete`, {
      method: "POST",
      body: JSON.stringify({ expectedVersion: 3, completed: false }),
    });
    const reopenedBody = (await reopened.json()) as TaskBody;
    expect(reopened.status).toBe(200);
    expect(reopenedBody.task.completedAt).toBeNull();
    expect(reopenedBody.task.completedBy).toBeNull();

    const step = await request(owner, `/api/v1/tasks/${created.id}/steps`, {
      method: "POST",
      body: JSON.stringify({ title: "  First step  " }),
    });
    const stepBody = (await step.json()) as StepBody;
    expect(step.status).toBe(201);
    expect(stepBody.step).toMatchObject({
      title: "First step",
      isCompleted: false,
      version: 1,
    });

    const stepUpdate = await request(owner, `/api/v1/steps/${stepBody.step.id}`, {
      method: "PATCH",
      body: JSON.stringify({ expectedVersion: 1, isCompleted: true }),
    });
    const stepUpdateBody = (await stepUpdate.json()) as StepBody;
    expect(stepUpdate.status).toBe(200);
    expect(stepUpdateBody.step).toMatchObject({ isCompleted: true, version: 2 });

    const moved = await request(owner, `/api/v1/tasks/${created.id}/move`, {
      method: "POST",
      body: JSON.stringify({
        expectedVersion: 4,
        targetListId: secondList.id,
      }),
    });
    const movedBody = (await moved.json()) as TaskBody;
    expect(moved.status).toBe(200);
    expect(movedBody.task.listId).toBe(secondList.id);
    expect(movedBody.task.steps).toHaveLength(1);
    expect(movedBody.task.steps[0]?.title).toBe("First step");

    const targetTasks = await request(owner, `/api/v1/lists/${secondList.id}/tasks`);
    const targetBody = (await targetTasks.json()) as TasksBody;
    expect(targetBody.tasks.map((task) => task.id)).toEqual([created.id]);

    const removedStep = await request(owner, `/api/v1/steps/${stepBody.step.id}`, {
      method: "DELETE",
    });
    expect(removedStep.status).toBe(204);

    const removed = await request(owner, `/api/v1/tasks/${created.id}`, {
      method: "DELETE",
    });
    expect(removed.status).toBe(204);

    const missing = await request(owner, `/api/v1/tasks/${created.id}`);
    expect(missing.status).toBe(404);
  });

  it("reorders between neighbours and rejects stale versions and malformed keys", async () => {
    const owner = identity();
    const list = await createApiList(owner, "Ordering");
    const first = await createApiTask(owner, list.id, { title: "First" });
    const second = await createApiTask(owner, list.id, { title: "Second" });
    const third = await createApiTask(owner, list.id, { title: "Third" });

    const reordered = await request(owner, `/api/v1/tasks/${third.id}/reorder`, {
      method: "POST",
      body: JSON.stringify({
        expectedVersion: third.version,
        sortKey: sortKeyBetween(first.sortKey, second.sortKey),
      }),
    });
    const reorderedBody = (await reordered.json()) as TaskBody;
    expect(reordered.status).toBe(200);
    expect(reorderedBody.task.version).toBe(2);

    const listed = await request(owner, `/api/v1/lists/${list.id}/tasks`);
    const listedBody = (await listed.json()) as TasksBody;
    expect(listedBody.tasks.map((task) => task.title)).toEqual([
      "First",
      "Third",
      "Second",
    ]);

    const stale = await request(owner, `/api/v1/tasks/${third.id}`, {
      method: "PATCH",
      body: JSON.stringify({ expectedVersion: 1, title: "Stale" }),
    });
    const staleBody = (await stale.json()) as ErrorBody;
    expect(stale.status).toBe(409);
    expect(staleBody.error.code).toBe("conflict");
    expect(staleBody.error.details).toMatchObject({
      current: { title: "Third", version: 2 },
    });

    const malformed = await request(owner, `/api/v1/tasks/${third.id}/reorder`, {
      method: "POST",
      body: JSON.stringify({ expectedVersion: 2, sortKey: "not a key" }),
    });
    expect(malformed.status).toBe(422);
  });

  it("enforces task and step boundaries", async () => {
    const owner = identity();
    const list = await createApiList(owner, "Boundaries");
    const task = await createApiTask(owner, list.id);

    const longTitle = await request(owner, `/api/v1/lists/${list.id}/tasks`, {
      method: "POST",
      body: JSON.stringify({ title: "a".repeat(1_001) }),
    });
    expect(longTitle.status).toBe(422);

    const longNotes = await request(owner, `/api/v1/tasks/${task.id}`, {
      method: "PATCH",
      body: JSON.stringify({ expectedVersion: 1, notes: "a".repeat(100_001) }),
    });
    expect(longNotes.status).toBe(422);

    const badTimeZone = await request(owner, `/api/v1/tasks/${task.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        expectedVersion: 1,
        dueTimeZone: "Mars/Olympus",
      }),
    });
    expect(badTimeZone.status).toBe(422);

    const longStep = await request(owner, `/api/v1/tasks/${task.id}/steps`, {
      method: "POST",
      body: JSON.stringify({ title: "a".repeat(501) }),
    });
    expect(longStep.status).toBe(422);

    const noVersion = await request(owner, `/api/v1/tasks/${task.id}`, {
      method: "PATCH",
      body: JSON.stringify({ title: "No version" }),
    });
    expect(noVersion.status).toBe(422);
  });

  it("lets members edit tasks and steps while hiding them from non-members", async () => {
    const owner = identity();
    const list = await createApiList(owner, "Shared");
    const task = await createApiTask(owner, list.id);
    const step = await request(owner, `/api/v1/tasks/${task.id}/steps`, {
      method: "POST",
      body: JSON.stringify({ title: "Step" }),
    });
    const stepBody = (await step.json()) as StepBody;

    const memberClaims = identity({ email: "member@example.com" });
    const member = (await ensureUser(env.DB, memberClaims)).user;
    await env.DB.prepare(
      "INSERT INTO list_members (list_id, user_id, role) VALUES (?, ?, 'editor')",
    )
      .bind(list.id, member.id)
      .run();

    const reader = await request(memberClaims, `/api/v1/tasks/${task.id}`);
    expect(reader.status).toBe(200);

    const memberWrite = await request(memberClaims, `/api/v1/tasks/${task.id}`, {
      method: "PATCH",
      body: JSON.stringify({ expectedVersion: 1, title: "Edited by member" }),
    });
    expect(memberWrite.status).toBe(200);

    const memberComplete = await request(
      memberClaims,
      `/api/v1/tasks/${task.id}/complete`,
      {
        method: "POST",
        body: JSON.stringify({ expectedVersion: 2, completed: true }),
      },
    );
    expect(memberComplete.status).toBe(200);

    const memberStep = await request(memberClaims, `/api/v1/steps/${stepBody.step.id}`, {
      method: "PATCH",
      body: JSON.stringify({ expectedVersion: 1, title: "Step edited" }),
    });
    expect(memberStep.status).toBe(200);

    const outsider = identity({ email: "outsider@example.com" });
    const outsiderRead = await request(outsider, `/api/v1/tasks/${task.id}`);
    expect(outsiderRead.status).toBe(404);

    const outsiderStep = await request(outsider, `/api/v1/steps/${stepBody.step.id}`, {
      method: "DELETE",
    });
    expect(outsiderStep.status).toBe(404);

    const outsiderCreate = await request(outsider, `/api/v1/lists/${list.id}/tasks`, {
      method: "POST",
      body: JSON.stringify({ title: "Nope" }),
    });
    expect(outsiderCreate.status).toBe(404);
  });

  it("returns 401 anonymously, rejects recurring moves, and filters list views", async () => {
    const anonymous = await createApp().request(
      "/api/v1/lists/00000000-0000-0000-0000-000000000000/tasks",
      undefined,
      env,
    );
    expect(anonymous.status).toBe(401);

    const owner = identity();
    const first = await createApiList(owner, "First");
    const second = await createApiList(owner, "Second");
    const task = await createApiTask(owner, first.id, { title: "Recurring" });
    await env.DB.prepare("UPDATE tasks SET recurrence_rule = ? WHERE id = ?")
      .bind("FREQ=DAILY", task.id)
      .run();

    const recurringMove = await request(owner, `/api/v1/tasks/${task.id}/move`, {
      method: "POST",
      body: JSON.stringify({ expectedVersion: 1, targetListId: second.id }),
    });
    const recurringBody = (await recurringMove.json()) as ErrorBody;
    expect(recurringMove.status).toBe(422);
    expect(recurringBody.error.code).toBe("validation_failed");

    const completed = await request(owner, `/api/v1/tasks/${task.id}/complete`, {
      method: "POST",
      body: JSON.stringify({ expectedVersion: 1, completed: true }),
    });
    expect(completed.status).toBe(200);

    const open = await request(owner, `/api/v1/lists/${first.id}/tasks?view=open`);
    const openBody = (await open.json()) as TasksBody;
    expect(openBody.tasks).toHaveLength(0);

    const done = await request(owner, `/api/v1/lists/${first.id}/tasks?view=completed`);
    const doneBody = (await done.json()) as TasksBody;
    expect(doneBody.tasks.map((item) => item.id)).toEqual([task.id]);
  });
});
