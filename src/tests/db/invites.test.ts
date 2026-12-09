import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { EntraClaims } from "../../worker/auth/types";
import { ensureUser } from "../../worker/auth/users";
import { createList, getListForUser } from "../../worker/lists/service";
import { INVITE_TTL_MS } from "../../shared/invites";
import {
  acceptInvite,
  createInvite,
  listInvites,
  meInvites,
  previewInvite,
  resendInvite,
  revokeInvite,
} from "../../worker/invites/service";
import type { Env } from "../../worker/types";

const testEnv = env as unknown as Env;

function claims(overrides: Partial<EntraClaims> = {}): EntraClaims {
  return {
    oid: crypto.randomUUID(),
    tid: crypto.randomUUID(),
    name: "Invite User",
    preferred_username: "invite@example.com",
    email: "invite@example.com",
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

function tokenFromPath(path: string): string {
  return path.split("/").pop() ?? "";
}

async function inviteFor(ownerId: string, listId: string, email = "invitee@example.com") {
  const result = await createInvite(env.DB, testEnv, ownerId, listId, email);
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("invite_create_failed");
  }

  return result;
}

describe("invitations against real local D1", () => {
  it("stores only a hash, expires in seven days, and returns a copyable path", async () => {
    const owner = await user();
    const list = await listFor(owner.id, "Roadmap");
    const before = Date.now();
    const created = await inviteFor(owner.id, list.id, "  First-Invitee@Example.COM ");

    expect(created.invite.email).toBe("first-invitee@example.com");
    expect(created.invite.status).toBe("pending");
    expect(created.invitePath.startsWith("/invite/")).toBe(true);
    expect(created.inviteUrl).toContain(created.invitePath);
    expect(created.emailSent).toBe(false);
    expect(created.emailError).toBe("not_configured");

    const token = tokenFromPath(created.invitePath);
    const row = await env.DB.prepare(
      "SELECT invited_email, role, token_hash, expires_at FROM list_invites WHERE id = ?",
    )
      .bind(created.invite.id)
      .first<{ invited_email: string; role: string; token_hash: string; expires_at: string }>();

    expect(row?.invited_email).toBe("first-invitee@example.com");
    expect(row?.role).toBe("editor");
    expect(row?.token_hash).not.toBe(token);
    expect(row?.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(new Date(row?.expires_at ?? 0).getTime()).toBeGreaterThanOrEqual(
      before + INVITE_TTL_MS - 5_000,
    );

    expect(await listInvites(env.DB, owner.id, list.id)).toMatchObject({
      ok: true,
      invites: [expect.objectContaining({ id: created.invite.id, status: "pending" })],
    });
    expect(await listInvites(env.DB, owner.id, "missing-list")).toEqual({
      ok: false,
      reason: "not_found",
    });
    expect(await listInvites(env.DB, (await user({ email: "viewer@example.com" })).id, list.id)).toEqual(
      { ok: false, reason: "not_found" },
    );
  });

  it("previews pending invitations and hides invalid states consistently", async () => {
    const owner = await user();
    const list = await listFor(owner.id);
    const created = await inviteFor(owner.id, list.id, "preview-invitee@example.com");
    const token = tokenFromPath(created.invitePath);

    expect(await previewInvite(env.DB, token)).toMatchObject({
      status: "pending",
      listName: "Shared",
    });
    expect(await previewInvite(env.DB, "not-a-real-token")).toEqual({ status: "invalid" });

    await env.DB.prepare("UPDATE list_invites SET expires_at = ? WHERE id = ?")
      .bind("2020-01-01T00:00:00.000Z", created.invite.id)
      .run();
    expect(await previewInvite(env.DB, token)).toEqual({ status: "invalid" });
  });

  it("accepts a matching email, adds editor membership, and rejects mismatches", async () => {
    const owner = await user();
    const invitee = await user({
      email: "accept-invitee@example.com",
      preferred_username: "accept-invitee",
    });
    const list = await listFor(owner.id);
    const created = await inviteFor(owner.id, list.id, "accept-invitee@example.com");
    const token = tokenFromPath(created.invitePath);

    expect(
      await acceptInvite(env.DB, invitee.id, claims({ email: "other@example.com" }), token),
    ).toMatchObject({ ok: false, reason: "email_mismatch" });

    const accepted = await acceptInvite(
      env.DB,
      invitee.id,
      claims({ email: "ACCEPT-INVITEE@example.com" }),
      token,
    );
    expect(accepted).toMatchObject({
      ok: true,
      list: { id: list.id, name: "Shared" },
      role: "editor",
    });

    expect(await getListForUser(env.DB, list.id, invitee.id)).toMatchObject({
      ok: true,
      list: { role: "editor" },
    });

    expect(
      await acceptInvite(env.DB, invitee.id, claims({ email: "accept-invitee@example.com" }), token),
    ).toEqual({ ok: false, reason: "invalid" });

    const noEmailInvite = await inviteFor(owner.id, list.id, "no-email@example.com");
    const noEmailUser = await user({ email: undefined, preferred_username: "no-email" });
    const acceptedWithoutEmail = await acceptInvite(
      env.DB,
      noEmailUser.id,
      claims({ email: undefined, preferred_username: "no-email" }),
      tokenFromPath(noEmailInvite.invitePath),
    );
    expect(acceptedWithoutEmail).toMatchObject({ ok: true, role: "editor" });
  });

  it("revokes immediately and resend invalidates the old token", async () => {
    const owner = await user();
    const list = await listFor(owner.id);
    const created = await inviteFor(owner.id, list.id, "resend-invitee@example.com");
    const oldToken = tokenFromPath(created.invitePath);

    expect(await revokeInvite(env.DB, owner.id, list.id, created.invite.id)).toEqual({ ok: true });
    expect(await previewInvite(env.DB, oldToken)).toEqual({ status: "invalid" });

    const resent = await resendInvite(env.DB, testEnv, owner.id, list.id, created.invite.id);
    expect(resent.ok).toBe(true);
    if (!resent.ok) {
      return;
    }

    expect(resent.invitePath).not.toBe(created.invitePath);
    expect(await previewInvite(env.DB, oldToken)).toEqual({ status: "invalid" });
    expect(await previewInvite(env.DB, tokenFromPath(resent.invitePath))).toMatchObject({
      status: "pending",
    });

    const invitee = await user({ email: "resend-invitee@example.com" });
    const accepted = await acceptInvite(
      env.DB,
      invitee.id,
      claims({ email: "resend-invitee@example.com" }),
      tokenFromPath(resent.invitePath),
    );
    expect(accepted.ok).toBe(true);
    expect(await resendInvite(env.DB, testEnv, owner.id, list.id, created.invite.id)).toEqual({
      ok: false,
      reason: "conflict",
    });
  });

  it("surfaces pending invites for the signed-in email only", async () => {
    const owner = await user();
    const list = await listFor(owner.id);
    const created = await inviteFor(owner.id, list.id, "Me-Invitee@Example.com");

    expect(await meInvites(env.DB, "me-invitee@example.com")).toEqual([
      expect.objectContaining({ id: created.invite.id, listName: "Shared" }),
    ]);
    expect(await meInvites(env.DB, "other@example.com")).toEqual([]);
    expect(await meInvites(env.DB, null)).toEqual([]);

    await revokeInvite(env.DB, owner.id, list.id, created.invite.id);
    expect(await meInvites(env.DB, "me-invitee@example.com")).toEqual([]);
  });

  it("rejects a member or an active duplicate invitation", async () => {
    const owner = await user({ email: "owner@example.com" });
    const list = await listFor(owner.id);
    await inviteFor(owner.id, list.id, "existing-invitee@example.com");

    expect(
      await createInvite(env.DB, testEnv, owner.id, list.id, "EXISTING-INVITEE@example.com"),
    ).toEqual({ ok: false, reason: "conflict" });

    const member = await user({ email: "member@example.com" });
    await env.DB.prepare(
      "INSERT INTO list_members (list_id, user_id, role) VALUES (?, ?, 'editor')",
    )
      .bind(list.id, member.id)
      .run();
    expect(
      await createInvite(env.DB, testEnv, owner.id, list.id, "member@example.com"),
    ).toEqual({ ok: false, reason: "conflict" });

    expect(
      await createInvite(env.DB, testEnv, owner.id, list.id, "owner@example.com"),
    ).toEqual({ ok: false, reason: "conflict" });
  });

  it("rate-limits owners to 20 invitations per hour", async () => {
    const owner = await user();
    const list = await listFor(owner.id);
    const now = new Date().toISOString();
    const expires = new Date(Date.now() + INVITE_TTL_MS).toISOString();

    for (let index = 0; index < 20; index += 1) {
      await env.DB.prepare(
        "INSERT INTO list_invites (id, list_id, invited_email, role, token_hash, invited_by, created_at, expires_at) VALUES (?, ?, ?, 'editor', ?, ?, ?, ?)",
      )
        .bind(
          crypto.randomUUID(),
          list.id,
          `person${index}@example.com`,
          idHash(index),
          owner.id,
          now,
          expires,
        )
        .run();
    }

    expect(
      await createInvite(env.DB, testEnv, owner.id, list.id, "overflow@example.com"),
    ).toMatchObject({ ok: false, reason: "rate_limited" });
  });
});

function idHash(index: number): string {
  return `${String(index).padStart(2, "0")}${"a".repeat(62)}`;
}
