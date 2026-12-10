import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { EntraClaims } from "../../worker/auth/types";
import { createApp } from "../../worker/app";
import { MAX_ATTACHMENT_BYTES } from "../../shared/constants";

type List = { id: string };
type Task = { id: string };
type Attachment = {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
};

function identity(overrides: Partial<EntraClaims> = {}): EntraClaims {
  return {
    oid: crypto.randomUUID(),
    tid: crypto.randomUUID(),
    name: "Attachment Host User",
    preferred_username: "attachment-host@example.com",
    email: "attachment-host@example.com",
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
  if (init.body && typeof init.body === "string" && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  return appFor(claims).request(path, { ...init, headers }, env);
}

async function createList(claims: EntraClaims): Promise<List> {
  const response = await request(claims, "/api/v1/lists", {
    method: "POST",
    body: JSON.stringify({ name: "Files" }),
  });
  const body = (await response.json()) as { list: List };
  expect(response.status).toBe(201);

  return body.list;
}

async function createTask(claims: EntraClaims, listId: string): Promise<Task> {
  const response = await request(claims, `/api/v1/lists/${listId}/tasks`, {
    method: "POST",
    body: JSON.stringify({ title: "File task" }),
  });
  const body = (await response.json()) as { task: Task };
  expect(response.status).toBe(201);

  return body.task;
}

async function upload(
  claims: EntraClaims,
  taskId: string,
  file: File,
): Promise<Response> {
  const form = new FormData();
  form.append("file", file);

  return request(claims, `/api/v1/tasks/${taskId}/attachments`, {
    method: "POST",
    body: form,
  });
}

describe("attachments API", () => {
  it("uploads and downloads with forced-download safety headers", async () => {
    const owner = identity();
    const list = await createList(owner);
    const task = await createTask(owner, list.id);

    const uploaded = await upload(
      owner,
      task.id,
      new File(["hello world"], "../../notes.txt", { type: "text/plain" }),
    );
    expect(uploaded.status).toBe(201);
    const body = (await uploaded.json()) as { attachment: Attachment };
    expect(body.attachment).toMatchObject({
      fileName: "notes.txt",
      contentType: "text/plain",
      sizeBytes: 11,
    });

    const listResponse = await request(owner, `/api/v1/tasks/${task.id}/attachments`);
    expect(listResponse.status).toBe(200);

    const download = await request(owner, `/api/v1/attachments/${body.attachment.id}`);
    expect(download.status).toBe(200);
    expect(await download.text()).toBe("hello world");
    expect(download.headers.get("Content-Disposition")).toContain("attachment;");
    expect(download.headers.get("Content-Disposition")).toContain("notes.txt");
    expect(download.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(download.headers.get("Cache-Control")).toBe("private, no-store");

    expect(
      (await request(owner, `/api/v1/attachments/${body.attachment.id}`, {
        method: "DELETE",
      })).status,
    ).toBe(204);
    expect(
      (await request(owner, `/api/v1/attachments/${body.attachment.id}`)).status,
    ).toBe(404);
  });

  it("returns 404 to non-members and 401 anonymously", async () => {
    const owner = identity();
    const outsider = identity({ email: "outsider@example.com" });
    const list = await createList(owner);
    const task = await createTask(owner, list.id);
    const uploaded = await upload(owner, task.id, new File(["secret"], "secret.txt"));
    const body = (await uploaded.json()) as { attachment: Attachment };

    expect((await request(outsider, `/api/v1/attachments/${body.attachment.id}`)).status).toBe(
      404,
    );
    expect(
      (await request(outsider, `/api/v1/attachments/${body.attachment.id}`, {
        method: "DELETE",
      })).status,
    ).toBe(404);

    const anonymous = await createApp().request(
      `/api/v1/attachments/${body.attachment.id}`,
      undefined,
      env,
    );
    expect(anonymous.status).toBe(401);
  });

  it("rate-limits uploads at 30 per minute", async () => {
    const owner = identity();
    const list = await createList(owner);
    let uploads = 0;

    for (let taskIndex = 0; taskIndex < 6; taskIndex += 1) {
      const task = await createTask(owner, list.id);
      for (let fileIndex = 0; fileIndex < 5; fileIndex += 1) {
        expect(
          (await upload(owner, task.id, new File(["x"], `${taskIndex}-${fileIndex}.txt`)))
            .status,
        ).toBe(201);
        uploads += 1;
      }
    }

    expect(uploads).toBe(30);
    const overflowTask = await createTask(owner, list.id);
    const limited = await upload(owner, overflowTask.id, new File(["x"], "overflow.txt"));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBeTruthy();
  });

  it("enforces the five-file and 25 MiB limits", async () => {
    const owner = identity();
    const list = await createList(owner);
    const task = await createTask(owner, list.id);

    for (let index = 0; index < 5; index += 1) {
      expect(
        (await upload(owner, task.id, new File([`file ${index}`], `${index}.txt`))).status,
      ).toBe(201);
    }

    const sixth = await upload(owner, task.id, new File(["six"], "six.txt"));
    expect(sixth.status).toBe(422);

    const secondTask = await createTask(owner, list.id);
    const large = await upload(
      owner,
      secondTask.id,
      new File([new Uint8Array(MAX_ATTACHMENT_BYTES + 1)], "large.bin"),
    );
    expect(large.status).toBe(413);
  });
});
