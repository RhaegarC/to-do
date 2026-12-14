import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { EntraClaims } from "../../worker/auth/types";
import { ensureUser } from "../../worker/auth/users";
import { deleteAccount, deletionPreflight } from "../../worker/account/service";
import { uploadAttachment } from "../../worker/attachments/service";
import { createList } from "../../worker/lists/service";
import { transferOwnership } from "../../worker/sharing/service";
import { completeTask, createTask } from "../../worker/tasks/service";

function claims(overrides: Partial<EntraClaims> = {}): EntraClaims {
  return {
    oid: crypto.randomUUID(),
    tid: crypto.randomUUID(),
    name: "Account User",
    preferred_username: "account@example.com",
    email: "account@example.com",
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

async function addMember(listId: string, userId: string) {
  await env.DB.prepare(
    "INSERT INTO list_members (list_id, user_id, role, joined_at) VALUES (?, ?, 'editor', ?)",
  )
    .bind(listId, userId, new Date().toISOString())
    .run();
}

async function taskFor(userId: string, listId: string, title: string) {
  const result = await createTask(env.DB, userId, listId, { title });
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("task_create_failed");
  }

  return result.task;
}

async function attachmentFor(userId: string, taskId: string, name: string) {
  const result = await uploadAttachment(
    env.DB,
    env.BUCKET,
    userId,
    taskId,
    new File([`content-${name}`], name, { type: "text/plain" }),
  );
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("attachment_upload_failed");
  }

  const row = await env.DB.prepare("SELECT r2_key FROM attachments WHERE id = ?")
    .bind(result.attachment.id)
    .first<{ r2_key: string }>();

  return { attachment: result.attachment, r2Key: row?.r2_key ?? "" };
}

async function count(sql: string, ...params: string[]) {
  const row = await env.DB.prepare(sql)
    .bind(...params)
    .first<{ total: number }>();

  return row?.total ?? 0;
}

describe("account deletion against real local D1", () => {
  it("blocks owned shared lists until they are transferred or deleted", async () => {
    const owner = await user({ email: "delete-blocked@example.com" });
    const member = await user({ email: "delete-blocked-member@example.com" });
    const shared = await listFor(owner.id, "Owned shared");
    await addMember(shared.id, member.id);

    const preflight = await deletionPreflight(env.DB, owner.id);
    expect(preflight.blocked).toBe(true);
    expect(preflight.ownedSharedLists).toHaveLength(1);
    expect(preflight.ownedSharedLists[0]).toMatchObject({
      id: shared.id,
      name: "Owned shared",
    });
    expect(preflight.ownedSharedLists[0]?.members.map((entry) => entry.userId).sort()).toEqual(
      [owner.id, member.id].sort(),
    );

    const result = await deleteAccount(env.DB, owner.id, env.BUCKET);
    expect(result).toMatchObject({ ok: false, reason: "blocked" });
    expect(await count("SELECT COUNT(*) AS total FROM users WHERE id = ?", owner.id)).toBe(1);
    expect(await count("SELECT COUNT(*) AS total FROM lists WHERE id = ?", shared.id)).toBe(1);
  });

  it("hard-deletes personal data while preserving shared content as Deleted user", async () => {
    const deleter = await user({ email: "deleter@example.com" });
    const otherOwner = await user({ email: "survivor@example.com" });
    const personal = await listFor(deleter.id, "Personal");
    const personalTask = await taskFor(deleter.id, personal.id, "Personal task");
    const personalAttachment = await attachmentFor(
      deleter.id,
      personalTask.id,
      "personal.txt",
    );
    const ownedShared = await listFor(deleter.id, "Owned shared");
    await addMember(ownedShared.id, otherOwner.id);
    const shared = await listFor(otherOwner.id, "Other shared");
    await addMember(shared.id, deleter.id);
    const sharedTask = await taskFor(deleter.id, shared.id, "Shared task");
    const sharedAttachment = await attachmentFor(deleter.id, sharedTask.id, "shared.txt");
    await completeTask(env.DB, deleter.id, sharedTask.id, {
      completed: true,
      expectedVersion: sharedTask.version,
    });

    await env.DB.prepare(
      "INSERT INTO my_day (user_id, task_id, day, created_at) VALUES (?, ?, '2026-12-14', ?)",
    )
      .bind(deleter.id, personalTask.id, new Date().toISOString())
      .run();
    await env.DB.prepare(
      `INSERT INTO import_jobs
         (id, user_id, status, include_shared, phase, counts, started_at, updated_at)
       VALUES (?, ?, 'completed', 0, 'completed', '{}', ?, ?)`,
    )
      .bind(
        crypto.randomUUID(),
        deleter.id,
        new Date().toISOString(),
        new Date().toISOString(),
      )
      .run();
    await env.DB.prepare(
      "INSERT INTO graph_import_map (user_id, entity_type, graph_id, local_id, imported_at) VALUES (?, 'task', 'graph-1', ?, ?)",
    )
      .bind(deleter.id, personalTask.id, new Date().toISOString())
      .run();
    await env.DB.prepare(
      "INSERT INTO graph_tombstones (user_id, entity_type, graph_id, deleted_at) VALUES (?, 'task', 'graph-2', ?)",
    )
      .bind(deleter.id, new Date().toISOString())
      .run();
    await env.DB.prepare(
      "INSERT INTO rate_limit_counters (key, window_start, count) VALUES (?, ?, 1)",
    )
      .bind(`upload:${deleter.id}:123`, Date.now())
      .run();
    const exportEventId = crypto.randomUUID();
    await env.DB.prepare(
      "INSERT INTO export_events (id, user_id, list_count, task_count, attachment_count, created_at) VALUES (?, ?, 1, 1, 1, ?)",
    )
      .bind(exportEventId, deleter.id, new Date().toISOString())
      .run();
    await env.DB.prepare(
      `INSERT INTO list_invites
         (id, list_id, invited_email, role, token_hash, invited_by, created_at, expires_at)
       VALUES (?, ?, ?, 'editor', ?, ?, ?, ?)`,
    )
      .bind(
        crypto.randomUUID(),
        shared.id,
        "deleter@example.com",
        crypto.randomUUID(),
        otherOwner.id,
        new Date().toISOString(),
        new Date(Date.now() + 86_400_000).toISOString(),
      )
      .run();
    await env.DB.prepare(
      `INSERT INTO list_invites
         (id, list_id, invited_email, role, token_hash, invited_by, created_at, expires_at)
       VALUES (?, ?, 'other@example.com', 'editor', ?, ?, ?, ?)`,
    )
      .bind(
        crypto.randomUUID(),
        shared.id,
        crypto.randomUUID(),
        deleter.id,
        new Date().toISOString(),
        new Date(Date.now() + 86_400_000).toISOString(),
      )
      .run();

    expect((await deletionPreflight(env.DB, deleter.id)).blocked).toBe(true);
    expect(
      await transferOwnership(env.DB, deleter.id, ownedShared.id, otherOwner.id),
    ).toMatchObject({ ok: true });
    expect((await deletionPreflight(env.DB, deleter.id)).blocked).toBe(false);

    expect(await deleteAccount(env.DB, deleter.id, env.BUCKET)).toEqual({ ok: true });

    expect(await count("SELECT COUNT(*) AS total FROM users WHERE id = ?", deleter.id)).toBe(0);
    expect(await count("SELECT COUNT(*) AS total FROM lists WHERE id = ?", personal.id)).toBe(0);
    expect(await count("SELECT COUNT(*) AS total FROM lists WHERE id = ?", ownedShared.id)).toBe(1);
    expect(await count("SELECT COUNT(*) AS total FROM lists WHERE id = ?", shared.id)).toBe(1);
    expect(
      await count("SELECT COUNT(*) AS total FROM list_members WHERE user_id = ?", deleter.id),
    ).toBe(0);
    expect(
      await count("SELECT COUNT(*) AS total FROM user_settings WHERE user_id = ?", deleter.id),
    ).toBe(0);
    expect(
      await count("SELECT COUNT(*) AS total FROM my_day WHERE user_id = ?", deleter.id),
    ).toBe(0);
    expect(
      await count("SELECT COUNT(*) AS total FROM import_jobs WHERE user_id = ?", deleter.id),
    ).toBe(0);
    expect(
      await count("SELECT COUNT(*) AS total FROM graph_import_map WHERE user_id = ?", deleter.id),
    ).toBe(0);
    expect(
      await count("SELECT COUNT(*) AS total FROM graph_tombstones WHERE user_id = ?", deleter.id),
    ).toBe(0);
    expect(
      await count("SELECT COUNT(*) AS total FROM rate_limit_counters WHERE key LIKE ?", `%:${deleter.id}:%`),
    ).toBe(0);
    expect(
      await count(
        "SELECT COUNT(*) AS total FROM list_invites WHERE invited_email = 'deleter@example.com' OR invited_by = ?",
        deleter.id,
      ),
    ).toBe(0);
    expect(
      await env.DB.prepare("SELECT user_id FROM export_events WHERE id = ?")
        .bind(exportEventId)
        .first<{
          user_id: string | null;
        }>(),
    ).toEqual({ user_id: null });

    expect(await env.BUCKET.get(personalAttachment.r2Key)).toBeNull();
    expect(await env.BUCKET.get(sharedAttachment.r2Key)).not.toBeNull();

    expect(
      await env.DB.prepare(
        "SELECT created_by, completed_by FROM tasks WHERE id = ?",
      )
        .bind(sharedTask.id)
        .first<{ created_by: string | null; completed_by: string | null }>(),
    ).toEqual({ created_by: null, completed_by: null });
    expect(
      await env.DB.prepare("SELECT uploaded_by FROM attachments WHERE id = ?")
        .bind(sharedAttachment.attachment.id)
        .first<{ uploaded_by: string | null }>(),
    ).toEqual({ uploaded_by: null });
    expect(await count("SELECT COUNT(*) AS total FROM users WHERE id = ?", otherOwner.id)).toBe(1);
  });
});
