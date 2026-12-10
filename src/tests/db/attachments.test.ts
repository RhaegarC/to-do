import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { EntraClaims } from "../../worker/auth/types";
import { ensureUser } from "../../worker/auth/users";
import { createList, deleteList } from "../../worker/lists/service";
import { createTask, deleteTask } from "../../worker/tasks/service";
import {
  deleteAttachment,
  getAttachment,
  listTaskAttachments,
  uploadAttachment,
} from "../../worker/attachments/service";
import { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS_PER_TASK } from "../../shared/constants";

function claims(overrides: Partial<EntraClaims> = {}): EntraClaims {
  return {
    oid: crypto.randomUUID(),
    tid: crypto.randomUUID(),
    name: "Attachment User",
    preferred_username: "attachment@example.com",
    email: "attachment@example.com",
    ...overrides,
  };
}

async function user(overrides: Partial<EntraClaims> = {}) {
  return (await ensureUser(env.DB, claims(overrides))).user;
}

async function listFor(ownerId: string) {
  const result = await createList(env.DB, ownerId, { name: "Attachments" });

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("list_create_failed");
  }

  return result.list;
}

async function taskFor(ownerId: string, listId: string) {
  const result = await createTask(env.DB, ownerId, listId, { title: "Task" });

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("task_create_failed");
  }

  return result.task;
}

function file(name: string, body = "hello", type = "text/plain") {
  return new File([body], name, { type });
}

async function attachmentKey(attachmentId: string) {
  const row = await env.DB.prepare("SELECT r2_key FROM attachments WHERE id = ?")
    .bind(attachmentId)
    .first<{ r2_key: string }>();

  return row?.r2_key ?? null;
}

describe("attachments against local D1 and R2", () => {
  it("uploads, lists, downloads, and deletes a private object", async () => {
    const owner = await user();
    const list = await listFor(owner.id);
    const task = await taskFor(owner.id, list.id);
    const uploaded = await uploadAttachment(
      env.DB,
      env.BUCKET,
      owner.id,
      task.id,
      file("../../notes.txt", "hello"),
    );

    expect(uploaded.ok).toBe(true);
    if (!uploaded.ok) {
      return;
    }

    expect(uploaded.attachment).toMatchObject({
      taskId: task.id,
      fileName: "notes.txt",
      contentType: "text/plain",
      sizeBytes: 5,
      uploadedBy: owner.id,
    });

    const key = await attachmentKey(uploaded.attachment.id);
    expect(key).toBe(`attachments/${uploaded.attachment.id}`);
    expect(await (await env.BUCKET.get(key ?? ""))?.text()).toBe("hello");

    expect(await listTaskAttachments(env.DB, owner.id, task.id)).toMatchObject({
      ok: true,
      attachments: [expect.objectContaining({ id: uploaded.attachment.id })],
    });

    const downloaded = await getAttachment(
      env.DB,
      env.BUCKET,
      owner.id,
      uploaded.attachment.id,
    );
    expect(downloaded.ok).toBe(true);
    if (downloaded.ok) {
      expect(await new Response(downloaded.body).text()).toBe("hello");
      expect(downloaded.attachment.fileName).toBe("notes.txt");
    }

    expect(
      await deleteAttachment(env.DB, env.BUCKET, owner.id, uploaded.attachment.id),
    ).toEqual({ ok: true });
    expect(await attachmentKey(uploaded.attachment.id)).toBeNull();
    expect(await env.BUCKET.get(key ?? "")).toBeNull();
  });

  it("enforces the 5-file and 25 MiB limits", async () => {
    const owner = await user();
    const list = await listFor(owner.id);
    const task = await taskFor(owner.id, list.id);

    for (let index = 0; index < MAX_ATTACHMENTS_PER_TASK; index += 1) {
      const uploaded = await uploadAttachment(
        env.DB,
        env.BUCKET,
        owner.id,
        task.id,
        file(`file-${index}.txt`),
      );
      expect(uploaded.ok).toBe(true);
    }

    expect(
      await uploadAttachment(env.DB, env.BUCKET, owner.id, task.id, file("overflow.txt")),
    ).toEqual({ ok: false, reason: "limit" });

    const secondTask = await taskFor(owner.id, list.id);
    expect(
      await uploadAttachment(
        env.DB,
        env.BUCKET,
        owner.id,
        secondTask.id,
        new File([new Uint8Array(MAX_ATTACHMENT_BYTES + 1)], "large.bin"),
      ),
    ).toEqual({ ok: false, reason: "too_large" });
  });

  it("hides attachments from non-members", async () => {
    const owner = await user();
    const outsider = await user({ email: "outsider@example.com" });
    const list = await listFor(owner.id);
    const task = await taskFor(owner.id, list.id);
    const uploaded = await uploadAttachment(
      env.DB,
      env.BUCKET,
      owner.id,
      task.id,
      file("secret.txt"),
    );
    expect(uploaded.ok).toBe(true);
    if (!uploaded.ok) {
      return;
    }

    expect(await getAttachment(env.DB, env.BUCKET, outsider.id, uploaded.attachment.id)).toEqual({
      ok: false,
      reason: "not_found",
    });
    expect(
      await deleteAttachment(env.DB, env.BUCKET, outsider.id, uploaded.attachment.id),
    ).toEqual({ ok: false, reason: "not_found" });
  });

  it("removes R2 objects when a task or list is deleted", async () => {
    const owner = await user();
    const list = await listFor(owner.id);
    const task = await taskFor(owner.id, list.id);
    const first = await uploadAttachment(
      env.DB,
      env.BUCKET,
      owner.id,
      task.id,
      file("task.txt"),
    );
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }

    const firstKey = await attachmentKey(first.attachment.id);
    expect(await deleteTask(env.DB, owner.id, task.id, env.BUCKET)).toEqual({ ok: true });
    expect(await env.BUCKET.get(firstKey ?? "")).toBeNull();

    const secondTask = await taskFor(owner.id, list.id);
    const second = await uploadAttachment(
      env.DB,
      env.BUCKET,
      owner.id,
      secondTask.id,
      file("list.txt"),
    );
    expect(second.ok).toBe(true);
    if (!second.ok) {
      return;
    }

    const secondKey = await attachmentKey(second.attachment.id);
    expect(await deleteList(env.DB, owner.id, list.id, env.BUCKET)).toEqual({ ok: true });
    expect(await env.BUCKET.get(secondKey ?? "")).toBeNull();
  });
});
