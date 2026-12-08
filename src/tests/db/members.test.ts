import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { EntraClaims } from "../../worker/auth/types";
import { ensureUser } from "../../worker/auth/users";
import { createList } from "../../worker/lists/service";
import {
  changeMemberRole,
  leaveList,
  listMembers,
  removeMember,
  transferOwnership,
} from "../../worker/sharing/service";

function claims(overrides: Partial<EntraClaims> = {}): EntraClaims {
  return {
    oid: crypto.randomUUID(),
    tid: crypto.randomUUID(),
    name: "Member User",
    preferred_username: "member@example.com",
    email: "member@example.com",
    ...overrides,
  };
}

async function user(overrides: Partial<EntraClaims> = {}) {
  return (await ensureUser(env.DB, claims(overrides))).user;
}

async function listFor(ownerId: string, name = "Shared") {
  const result = await createList(env.DB, ownerId, { name });

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("list_create_failed");
  }

  return result.list;
}

async function addMember(listId: string, userId: string, role: string) {
  await env.DB.prepare(
    "INSERT INTO list_members (list_id, user_id, role) VALUES (?, ?, ?)",
  )
    .bind(listId, userId, role)
    .run();
}

async function roleOf(listId: string, userId: string) {
  const row = await env.DB.prepare(
    "SELECT role FROM list_members WHERE list_id = ? AND user_id = ?",
  )
    .bind(listId, userId)
    .first<{ role: string }>();

  return row?.role ?? null;
}

describe("membership lifecycle against real local D1", () => {
  it("lists members for any member and hides the list from non-members", async () => {
    const owner = await user();
    const editor = await user({ email: "editor@example.com" });
    const viewer = await user({ email: "viewer@example.com" });
    const outsider = await user({ email: "outsider@example.com" });
    const list = await listFor(owner.id);
    await addMember(list.id, editor.id, "editor");
    await addMember(list.id, viewer.id, "viewer");

    const result = await listMembers(env.DB, owner.id, list.id);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.members.map((member) => member.role).sort()).toEqual([
        "editor",
        "owner",
        "viewer",
      ]);
      expect(result.members[0]?.role).toBe("owner");
    }

    expect(await listMembers(env.DB, viewer.id, list.id)).toMatchObject({ ok: true });
    expect(await listMembers(env.DB, outsider.id, list.id)).toEqual({
      ok: false,
      reason: "not_found",
    });
  });

  it("lets the owner change editor/viewer roles and rejects owner changes", async () => {
    const owner = await user();
    const editor = await user({ email: "editor@example.com" });
    const list = await listFor(owner.id);
    await addMember(list.id, editor.id, "editor");

    const changed = await changeMemberRole(env.DB, owner.id, list.id, editor.id, "viewer");
    expect(changed.ok && changed.member.role).toBe("viewer");
    expect(await roleOf(list.id, editor.id)).toBe("viewer");

    expect(
      await changeMemberRole(env.DB, editor.id, list.id, owner.id, "viewer"),
    ).toEqual({ ok: false, reason: "forbidden" });
    expect(
      await changeMemberRole(env.DB, owner.id, list.id, owner.id, "editor"),
    ).toEqual({ ok: false, reason: "invalid" });
    expect(
      await changeMemberRole(env.DB, owner.id, list.id, "missing-user", "viewer"),
    ).toEqual({ ok: false, reason: "not_found" });
  });

  it("removes members immediately without deleting list content", async () => {
    const owner = await user();
    const editor = await user({ email: "editor@example.com" });
    const list = await listFor(owner.id);
    await addMember(list.id, editor.id, "editor");

    expect(await removeMember(env.DB, owner.id, list.id, editor.id)).toEqual({ ok: true });
    expect(await roleOf(list.id, editor.id)).toBeNull();
    expect(
      await env.DB.prepare("SELECT id FROM lists WHERE id = ?").bind(list.id).first(),
    ).not.toBeNull();

    expect(await removeMember(env.DB, owner.id, list.id, owner.id)).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(await removeMember(env.DB, editor.id, list.id, "someone")).toEqual({
      ok: false,
      reason: "not_found",
    });
    expect(await removeMember(env.DB, owner.id, list.id, "missing-user")).toEqual({
      ok: false,
      reason: "not_found",
    });
  });

  it("lets non-owners leave but refuses owner leave", async () => {
    const owner = await user();
    const viewer = await user({ email: "viewer@example.com" });
    const list = await listFor(owner.id);
    await addMember(list.id, viewer.id, "viewer");

    expect(await leaveList(env.DB, owner.id, list.id)).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(await leaveList(env.DB, viewer.id, list.id)).toEqual({ ok: true });
    expect(await roleOf(list.id, viewer.id)).toBeNull();
    expect(
      await env.DB.prepare("SELECT id FROM lists WHERE id = ?").bind(list.id).first(),
    ).not.toBeNull();
    expect(await leaveList(env.DB, viewer.id, list.id)).toEqual({
      ok: false,
      reason: "not_found",
    });
  });

  it("transfers ownership atomically and demotes the previous owner to editor", async () => {
    const owner = await user();
    const viewer = await user({ email: "viewer@example.com" });
    const outsider = await user({ email: "outsider@example.com" });
    const list = await listFor(owner.id);
    await addMember(list.id, viewer.id, "viewer");

    const transferred = await transferOwnership(env.DB, owner.id, list.id, viewer.id);
    expect(transferred.ok).toBe(true);

    expect(await roleOf(list.id, owner.id)).toBe("editor");
    expect(await roleOf(list.id, viewer.id)).toBe("owner");

    const row = await env.DB.prepare(
      "SELECT owner_user_id, version FROM lists WHERE id = ?",
    )
      .bind(list.id)
      .first<{ owner_user_id: string; version: number }>();
    expect(row?.owner_user_id).toBe(viewer.id);
    expect(row?.version).toBe(2);

    const owners = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM list_members WHERE list_id = ? AND role = 'owner'",
    )
      .bind(list.id)
      .first<{ total: number }>();
    expect(owners?.total).toBe(1);

    expect(
      await transferOwnership(env.DB, owner.id, list.id, viewer.id),
    ).toEqual({ ok: false, reason: "forbidden" });

    expect(
      await transferOwnership(env.DB, viewer.id, list.id, outsider.id),
    ).toEqual({ ok: false, reason: "not_found" });
    expect(
      await transferOwnership(env.DB, viewer.id, list.id, viewer.id),
    ).toEqual({ ok: false, reason: "invalid" });
  });
});
