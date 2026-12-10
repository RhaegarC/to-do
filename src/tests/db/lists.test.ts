import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { EntraClaims } from "../../worker/auth/types";
import { ensureUser } from "../../worker/auth/users";
import {
  createList,
  deleteList,
  getListForUser,
  getListsForUser,
  updateList,
} from "../../worker/lists/service";
import { sortKeyBetween } from "../../shared/lists";

function claims(overrides: Partial<EntraClaims> = {}): EntraClaims {
  return {
    oid: crypto.randomUUID(),
    tid: crypto.randomUUID(),
    name: "List User",
    preferred_username: "list@example.com",
    email: "list@example.com",
    ...overrides,
  };
}

async function user(overrides: Partial<EntraClaims> = {}) {
  return (await ensureUser(env.DB, claims(overrides))).user;
}

function id(prefix: string) {
  return `${prefix}_${crypto.randomUUID()}`;
}

async function count(table: string, column: string, value: string) {
  const row = await env.DB.prepare(`SELECT COUNT(*) AS total FROM ${table} WHERE ${column} = ?`)
    .bind(value)
    .first<{ total: number }>();

  return row?.total ?? 0;
}

describe("list service against the real local D1 engine", () => {
  it("creates the list and owner membership together and defaults the first list", async () => {
    const owner = await user({ email: "owner@example.com" });
    const created = await createList(env.DB, owner.id, { name: "  Work  " });

    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }

    expect(created.list).toMatchObject({
      name: "Work",
      isDefault: true,
      role: "owner",
      memberCount: 1,
      version: 1,
    });
    expect(created.list.sortKey).toBe("a0");

    const membership = await env.DB.prepare(
      "SELECT role FROM list_members WHERE list_id = ? AND user_id = ?",
    )
      .bind(created.list.id, owner.id)
      .first<{ role: string }>();
    expect(membership?.role).toBe("owner");

    const settings = await env.DB.prepare(
      "SELECT default_list_id FROM user_settings WHERE user_id = ?",
    )
      .bind(owner.id)
      .first<{ default_list_id: string | null }>();
    expect(settings?.default_list_id).toBe(created.list.id);

    const lists = await getListsForUser(env.DB, owner.id);
    expect(lists).toHaveLength(1);
    expect(lists[0]?.id).toBe(created.list.id);
  });

  it("does not leave a list behind when the owner membership cannot be written", async () => {
    await expect(
      createList(env.DB, id("missing-user"), { name: "Orphan list" }),
    ).rejects.toThrow();

    expect(await count("lists", "name", "Orphan list")).toBe(0);
  });

  it("rolls back the list row when the owner membership insert fails", async () => {
    const owner = await user();

    await env.DB
      .prepare(
        `CREATE TRIGGER fail_owner_membership
         BEFORE INSERT ON list_members
         BEGIN
           SELECT RAISE(ABORT, 'membership_failed');
         END`,
      )
      .run();

    try {
      await expect(
        createList(env.DB, owner.id, { name: "Atomic list" }),
      ).rejects.toThrow();
    } finally {
      await env.DB.prepare("DROP TRIGGER fail_owner_membership").run();
    }

    expect(await count("lists", "name", "Atomic list")).toBe(0);
  });

  it("creates later lists after the last key without making them default", async () => {
    const owner = await user();
    const first = await createList(env.DB, owner.id, { name: "First" });
    const second = await createList(env.DB, owner.id, { name: "Second" });

    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) {
      return;
    }

    expect(second.list.sortKey > first.list.sortKey).toBe(true);
    expect(second.list.isDefault).toBe(false);
    expect(await getListsForUser(env.DB, owner.id)).toHaveLength(2);
  });

  it("lets a member read but not mutate a list", async () => {
    const owner = await user();
    const member = await user({ email: "member@example.com" });
    const outsider = await user({ email: "outsider@example.com" });
    const created = await createList(env.DB, owner.id, { name: "Shared" });

    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }

    await env.DB.prepare(
      "INSERT INTO list_members (list_id, user_id, role) VALUES (?, ?, ?)",
    )
      .bind(created.list.id, member.id, "editor")
      .run();

    const readable = await getListForUser(env.DB, created.list.id, member.id);
    expect(readable.ok).toBe(true);
    if (readable.ok) {
      expect(readable.list.role).toBe("editor");
    }

    const denied = await updateList(env.DB, member.id, created.list.id, {
      expectedVersion: 1,
      name: "Hijacked",
    });
    expect(denied).toEqual({ ok: false, reason: "forbidden" });

    const removed = await deleteList(env.DB, member.id, created.list.id);
    expect(removed).toEqual({ ok: false, reason: "forbidden" });

    const missing = await updateList(env.DB, outsider.id, created.list.id, {
      expectedVersion: 1,
      name: "Missing",
    });
    expect(missing).toEqual({ ok: false, reason: "not_found" });
  });

  it("reorders between neighbours with an expected version and rejects a stale update", async () => {
    const owner = await user();
    const first = await createList(env.DB, owner.id, { name: "First" });
    const second = await createList(env.DB, owner.id, { name: "Second" });
    const third = await createList(env.DB, owner.id, { name: "Third" });

    expect(first.ok && second.ok && third.ok).toBe(true);
    if (!first.ok || !second.ok || !third.ok) {
      return;
    }

    const reordered = await updateList(env.DB, owner.id, third.list.id, {
      expectedVersion: third.list.version,
      sortKey: sortKeyBetween(first.list.sortKey, second.list.sortKey),
    });

    expect(reordered.ok).toBe(true);
    if (reordered.ok) {
      expect(reordered.list.version).toBe(2);
    }

    const ordered = await getListsForUser(env.DB, owner.id);
    expect(ordered.map((list) => list.name)).toEqual(["First", "Third", "Second"]);

    const stale = await updateList(env.DB, owner.id, third.list.id, {
      expectedVersion: third.list.version,
      name: "Stale",
    });

    expect(stale.ok).toBe(false);
    if (!stale.ok) {
      expect(stale.reason).toBe("stale");
      if (stale.reason === "stale") {
        expect(stale.current.name).toBe("Third");
      }
    }
  });

  it("moves the default marker and clears it when the default is deleted", async () => {
    const owner = await user();
    const first = await createList(env.DB, owner.id, { name: "First" });
    const second = await createList(env.DB, owner.id, { name: "Second" });

    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) {
      return;
    }

    const switched = await updateList(env.DB, owner.id, second.list.id, {
      expectedVersion: second.list.version,
      isDefault: true,
    });
    expect(switched.ok).toBe(true);

    const rows = await env.DB.prepare(
      "SELECT id, is_default FROM lists WHERE id IN (?, ?) ORDER BY sort_key",
    )
      .bind(first.list.id, second.list.id)
      .all<{ id: string; is_default: number }>();
    expect(rows.results).toEqual([
      { id: first.list.id, is_default: 0 },
      { id: second.list.id, is_default: 1 },
    ]);

    const settings = await env.DB.prepare(
      "SELECT default_list_id FROM user_settings WHERE user_id = ?",
    )
      .bind(owner.id)
      .first<{ default_list_id: string | null }>();
    expect(settings?.default_list_id).toBe(second.list.id);

    expect(await deleteList(env.DB, owner.id, second.list.id)).toEqual({ ok: true });

    const after = await env.DB.prepare(
      "SELECT default_list_id FROM user_settings WHERE user_id = ?",
    )
      .bind(owner.id)
      .first<{ default_list_id: string | null }>();
    expect(after?.default_list_id).toBeNull();
  });

  it("hard-deletes the list and all of its children", async () => {
    const owner = await user();
    const created = await createList(env.DB, owner.id, { name: "Delete me" });

    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }

    const listId = created.list.id;
    const taskId = id("task");
    const stepId = id("step");
    const attachmentId = id("attachment");
    const inviteId = id("invite");

    await env.DB.prepare(
      "INSERT INTO tasks (id, list_id, title, sort_key) VALUES (?, ?, ?, ?)",
    )
      .bind(taskId, listId, "Task", "a0")
      .run();
    await env.DB.prepare(
      "INSERT INTO task_steps (id, task_id, title, sort_key) VALUES (?, ?, ?, ?)",
    )
      .bind(stepId, taskId, "Step", "a0")
      .run();
    await env.DB.prepare(
      "INSERT INTO attachments (id, task_id, r2_key, file_name, content_type, size_bytes) VALUES (?, ?, ?, ?, ?, ?)",
    )
      .bind(attachmentId, taskId, id("r2"), "file.txt", "text/plain", 1)
      .run();
    await env.DB.prepare(
      "INSERT INTO list_invites (id, list_id, invited_email, role, token_hash, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
      .bind(inviteId, listId, "invitee@example.com", "editor", id("hash"), new Date().toISOString())
      .run();

    expect(await deleteList(env.DB, owner.id, listId)).toEqual({ ok: true });

    expect(await count("lists", "id", listId)).toBe(0);
    expect(await count("list_members", "list_id", listId)).toBe(0);
    expect(await count("tasks", "list_id", listId)).toBe(0);
    expect(await count("task_steps", "id", stepId)).toBe(0);
    expect(await count("attachments", "id", attachmentId)).toBe(0);
    expect(await count("list_invites", "id", inviteId)).toBe(0);
  });
});
