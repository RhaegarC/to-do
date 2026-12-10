import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { EntraClaims } from "../../worker/auth/types";
import { ensureUser } from "../../worker/auth/users";
import { uploadAttachment } from "../../worker/attachments/service";
import { collectExport, exportRetryAfter, recordExport } from "../../worker/export/service";
import { createList } from "../../worker/lists/service";
import { createStep, createTask } from "../../worker/tasks/service";

function claims(overrides: Partial<EntraClaims> = {}): EntraClaims {
  return {
    oid: crypto.randomUUID(),
    tid: crypto.randomUUID(),
    name: "Export User",
    preferred_username: "export@example.com",
    email: "export@example.com",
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

describe("export collection against real local D1", () => {
  it("includes every accessible list and excludes other users' private lists", async () => {
    const owner = await user({ email: "export-owner@example.com" });
    const member = await user({ email: "export-member@example.com" });
    const outsider = await user({ email: "export-outsider@example.com" });
    const personal = await listFor(member.id, "Member personal");
    const shared = await listFor(owner.id, "Shared projects");
    const hidden = await listFor(outsider.id, "Hidden personal");

    await env.DB.prepare(
      "INSERT INTO list_members (list_id, user_id, role, joined_at) VALUES (?, ?, 'editor', ?)",
    )
      .bind(shared.id, member.id, new Date().toISOString())
      .run();

    const sharedTask = await createTask(env.DB, owner.id, shared.id, {
      title: "Shared task",
      notes: "Shared notes",
      dueAt: "2026-12-12T09:00:00.000Z",
      importance: "high",
    });
    expect(sharedTask.ok).toBe(true);
    if (!sharedTask.ok) {
      return;
    }

    await createStep(env.DB, owner.id, sharedTask.task.id, { title: "Shared step" });
    await env.DB.prepare(
      `INSERT INTO task_linked_resources
         (id, task_id, application_name, display_name, url, created_at)
       VALUES (?, ?, 'Notes', 'Reference', 'https://example.com/ref', ?)`,
    )
      .bind(crypto.randomUUID(), sharedTask.task.id, new Date().toISOString())
      .run();
    await uploadAttachment(
      env.DB,
      env.BUCKET,
      owner.id,
      sharedTask.task.id,
      new File(["exported"], "exported.txt", { type: "text/plain" }),
    );

    const ownTask = await createTask(env.DB, member.id, personal.id, {
      title: "Personal task",
    });
    expect(ownTask.ok).toBe(true);

    const collection = await collectExport(
      env.DB,
      member.id,
      new Date("2026-12-10T12:00:00.000Z"),
    );

    expect(collection).not.toBeNull();
    if (!collection) {
      return;
    }

    expect(collection.counts).toEqual({ lists: 2, tasks: 2, attachments: 1 });
    expect(collection.payload.user.id).toBe(member.id);
    expect(collection.payload.memberships).toHaveLength(2);
    expect(collection.payload.lists.map((list) => list.name).sort()).toEqual([
      "Member personal",
      "Shared projects",
    ]);
    expect(collection.payload.lists.some((list) => list.id === hidden.id)).toBe(false);

    const sharedExport = collection.payload.lists.find((list) => list.id === shared.id);
    expect(sharedExport).toMatchObject({ role: "editor", memberCount: 2 });
    expect(sharedExport?.tasks[0]).toMatchObject({
      title: "Shared task",
      notes: "Shared notes",
      importance: "high",
    });
    expect(sharedExport?.tasks[0]?.steps[0]?.title).toBe("Shared step");
    expect(sharedExport?.tasks[0]?.linkedResources[0]?.url).toBe(
      "https://example.com/ref",
    );
    expect(sharedExport?.tasks[0]?.attachments[0]).toMatchObject({
      fileName: "exported.txt",
      contentType: "text/plain",
      sizeBytes: 8,
    });
  });

  it("rate-limits exports and audits them without task content", async () => {
    const owner = await user({ email: "export-rate@example.com" });
    await listFor(owner.id, "Rate list");
    const now = new Date("2026-12-10T12:00:00.000Z");

    expect(await exportRetryAfter(env.DB, owner.id, now.getTime())).toBeNull();
    await recordExport(env.DB, owner.id, { lists: 1, tasks: 0, attachments: 0 }, now);

    const retry = await exportRetryAfter(env.DB, owner.id, now.getTime() + 1000);
    expect(retry).toBe(3599);
    expect(
      await exportRetryAfter(env.DB, owner.id, now.getTime() + 60 * 60_000),
    ).toBeNull();

    const event = await env.DB.prepare(
      "SELECT user_id, list_count, task_count, attachment_count FROM export_events WHERE user_id = ?",
    )
      .bind(owner.id)
      .first<{
        user_id: string | null;
        list_count: number;
        task_count: number;
        attachment_count: number;
      }>();
    expect(event).toEqual({
      user_id: owner.id,
      list_count: 1,
      task_count: 0,
      attachment_count: 0,
    });

    await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(owner.id).run();
    const anonymized = await env.DB.prepare(
      "SELECT user_id FROM export_events ORDER BY created_at DESC LIMIT 1",
    ).first<{ user_id: string | null }>();
    expect(anonymized).toEqual({ user_id: null });
  });
});
