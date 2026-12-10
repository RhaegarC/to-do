import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { EntraClaims } from "../../worker/auth/types";
import { createApp } from "../../worker/app";

type List = { id: string };
type Task = { id: string; version: number };

function identity(overrides: Partial<EntraClaims> = {}): EntraClaims {
  return {
    oid: crypto.randomUUID(),
    tid: crypto.randomUUID(),
    name: "Polling Host User",
    preferred_username: "polling@example.com",
    email: "polling@example.com",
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
    body: JSON.stringify({ name: "Polling list" }),
  });
  const body = (await response.json()) as { list: List };
  expect(response.status).toBe(201);

  return body.list;
}

async function createTask(claims: EntraClaims, listId: string): Promise<Task> {
  const response = await request(claims, `/api/v1/lists/${listId}/tasks`, {
    method: "POST",
    body: JSON.stringify({ title: "Polling task" }),
  });
  const body = (await response.json()) as { task: Task };
  expect(response.status).toBe(201);

  return body.task;
}

async function snapshot(claims: EntraClaims, listId: string, etag?: string) {
  const headers = new Headers();
  if (etag) {
    headers.set("If-None-Match", etag);
  }

  return request(claims, `/api/v1/lists/${listId}/tasks`, { headers });
}

async function etagOf(claims: EntraClaims, listId: string): Promise<string> {
  const response = await snapshot(claims, listId);
  expect(response.status).toBe(200);
  const etag = response.headers.get("ETag");

  expect(etag).toBeTruthy();

  return etag ?? "";
}

describe("list task snapshot ETags", () => {
  it("returns 304 for an unchanged snapshot", async () => {
    const owner = identity();
    const list = await createList(owner);
    await createTask(owner, list.id);
    const etag = await etagOf(owner, list.id);

    const unchanged = await snapshot(owner, list.id, etag);
    expect(unchanged.status).toBe(304);
    expect(unchanged.headers.get("ETag")).toBe(etag);
    expect(await unchanged.text()).toBe("");
  });

  it("changes the ETag after task, step, attachment, and My Day mutations", async () => {
    const owner = identity();
    const list = await createList(owner);
    const task = await createTask(owner, list.id);
    let etag = await etagOf(owner, list.id);

    const updated = await request(owner, `/api/v1/tasks/${task.id}`, {
      method: "PATCH",
      body: JSON.stringify({ expectedVersion: 1, title: "Changed" }),
    });
    expect(updated.status).toBe(200);
    let next = await etagOf(owner, list.id);
    expect(next).not.toBe(etag);
    etag = next;

    const step = await request(owner, `/api/v1/tasks/${task.id}/steps`, {
      method: "POST",
      body: JSON.stringify({ title: "Step" }),
    });
    expect(step.status).toBe(201);
    next = await etagOf(owner, list.id);
    expect(next).not.toBe(etag);
    etag = next;

    const attachmentId = crypto.randomUUID();
    await env.DB.prepare(
      "INSERT INTO attachments (id, task_id, r2_key, file_name, content_type, size_bytes) VALUES (?, ?, ?, ?, ?, ?)",
    )
      .bind(attachmentId, task.id, `r2-${attachmentId}`, "file.txt", "text/plain", 1)
      .run();
    next = await etagOf(owner, list.id);
    expect(next).not.toBe(etag);
    etag = next;

    expect(
      (await request(owner, `/api/v1/tasks/${task.id}/my-day`, { method: "POST" })).status,
    ).toBe(204);
    next = await etagOf(owner, list.id);
    expect(next).not.toBe(etag);
    etag = next;

    expect(
      (
        await request(owner, `/api/v1/tasks/${task.id}/my-day`, {
          method: "DELETE",
        })
      ).status,
    ).toBe(204);
    expect(await etagOf(owner, list.id)).not.toBe(etag);
  });

  it("changes the ETag when a task is deleted", async () => {
    const owner = identity();
    const list = await createList(owner);
    const task = await createTask(owner, list.id);
    const before = await etagOf(owner, list.id);

    const removed = await request(owner, `/api/v1/tasks/${task.id}`, {
      method: "DELETE",
    });
    expect(removed.status).toBe(204);
    expect(await etagOf(owner, list.id)).not.toBe(before);
  });
});
