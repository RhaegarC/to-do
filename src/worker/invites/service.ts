import type { EntraClaims } from "../auth/types";
import { getEmailProvider } from "../email/provider";
import { getListForUser } from "../lists/service";
import type { Env } from "../types";
import { INVITE_RATE_LIMIT_PER_HOUR } from "../../shared/limits";
import {
  emailMatches,
  generateInviteToken,
  hashInviteToken,
  inviteExpiry,
  inviteStatus,
  normalizeEmail,
  type InviteStatus,
} from "../../shared/invites";

export type InviteRecord = {
  id: string;
  email: string;
  status: InviteStatus;
  expiresAt: string;
  createdAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
};

export type InviteResult =
  | {
      ok: true;
      invite: InviteRecord;
      invitePath: string;
      inviteUrl: string;
      emailSent: boolean;
      emailError?: "not_configured" | "provider_error";
    }
  | { ok: false; reason: "not_found" | "forbidden" | "conflict" }
  | { ok: false; reason: "rate_limited"; retryAfterSeconds: number };

export type InviteListResult =
  | { ok: true; invites: InviteRecord[] }
  | { ok: false; reason: "not_found" | "forbidden" };

export type InviteMutationResult =
  | { ok: true }
  | { ok: false; reason: "not_found" | "forbidden" | "conflict" };

export type PreviewResult =
  | {
      status: "pending";
      listName: string;
      inviterName: string;
      expiresAt: string;
    }
  | { status: "invalid" };

export type AcceptResult =
  | {
      ok: true;
      list: { id: string; name: string };
      role: "owner" | "editor";
    }
  | { ok: false; reason: "invalid" | "email_mismatch"; email?: string };

type InviteRow = {
  id: string;
  list_id: string;
  invited_email: string;
  expires_at: string;
  created_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
};

type InvitePreviewRow = InviteRow & {
  list_name: string;
  inviter_name: string | null;
};

const HOURLY_LIMIT = INVITE_RATE_LIMIT_PER_HOUR;

function toRecord(row: InviteRow): InviteRecord {
  return {
    id: row.id,
    email: row.invited_email,
    status: inviteStatus({
      expiresAt: row.expires_at,
      acceptedAt: row.accepted_at,
      revokedAt: row.revoked_at,
    }),
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    acceptedAt: row.accepted_at,
    revokedAt: row.revoked_at,
  };
}

function inviteOrigin(env: Env): string {
  return (
    (env.ALLOWED_ORIGINS ?? "http://localhost:5173")
      .split(",")
      .map((origin) => origin.trim())
      .find(Boolean) ?? "http://localhost:5173"
  ).replace(/\/$/, "");
}

function inviteLink(env: Env, token: string) {
  return {
    path: `/invite/${token}`,
    url: `${inviteOrigin(env)}/invite/${token}`,
  };
}

async function countRecent(
  db: D1Database,
  column: "invited_by" | "list_id",
  value: string,
  cutoff: string,
): Promise<number> {
  const row = await db
    .prepare(`SELECT COUNT(*) AS total FROM list_invites WHERE ${column} = ? AND created_at > ?`)
    .bind(value, cutoff)
    .first<{ total: number }>();

  return row?.total ?? 0;
}

async function activeInvite(
  db: D1Database,
  listId: string,
  email: string,
): Promise<InviteRow | null> {
  const row = await db
    .prepare(
      `SELECT id, list_id, invited_email, expires_at, created_at, accepted_at, revoked_at
       FROM list_invites
       WHERE list_id = ? AND invited_email = ?
       ORDER BY created_at DESC
       LIMIT 1`,
    )
    .bind(listId, email)
    .first<InviteRow>();

  if (!row) {
    return null;
  }

  return inviteStatus({
    expiresAt: row.expires_at,
    acceptedAt: row.accepted_at,
    revokedAt: row.revoked_at,
  }) === "pending"
    ? row
    : null;
}

async function existingMemberByEmail(
  db: D1Database,
  listId: string,
  email: string,
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS found
       FROM list_members m
       JOIN users u ON u.id = m.user_id
       WHERE m.list_id = ? AND lower(u.email) = ?
       LIMIT 1`,
    )
    .bind(listId, email)
    .first<{ found: number }>();

  return Boolean(row);
}

async function actorName(db: D1Database, userId: string): Promise<string> {
  const row = await db
    .prepare("SELECT display_name FROM users WHERE id = ?")
    .bind(userId)
    .first<{ display_name: string }>();

  return row?.display_name || "A teammate";
}

async function sendInvite(
  env: Env,
  input: {
    email: string;
    listName: string;
    inviterName: string;
    inviteUrl: string;
  },
): Promise<{ emailSent: boolean; emailError?: "not_configured" | "provider_error" }> {
  const result = await getEmailProvider(env).sendInvite({
    to: input.email,
    listName: input.listName,
    inviterName: input.inviterName,
    inviteUrl: input.inviteUrl,
  });

  return result.ok
    ? { emailSent: true }
    : { emailSent: false, emailError: result.error };
}

export async function createInvite(
  db: D1Database,
  env: Env,
  actorId: string,
  listId: string,
  emailInput: string,
): Promise<InviteResult> {
  const access = await getListForUser(db, listId, actorId);

  if (!access.ok) {
    return { ok: false, reason: "not_found" };
  }

  if (access.list.role !== "owner") {
    return { ok: false, reason: "forbidden" };
  }

  const email = normalizeEmail(emailInput);
  const now = new Date();
  const cutoff = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
  const perUser = await countRecent(db, "invited_by", actorId, cutoff);
  const perList = await countRecent(db, "list_id", listId, cutoff);

  if (perUser >= HOURLY_LIMIT || perList >= HOURLY_LIMIT) {
    return { ok: false, reason: "rate_limited", retryAfterSeconds: 3600 };
  }

  if (await activeInvite(db, listId, email)) {
    return { ok: false, reason: "conflict" };
  }

  if (await existingMemberByEmail(db, listId, email)) {
    return { ok: false, reason: "conflict" };
  }

  const token = generateInviteToken();
  const tokenHash = await hashInviteToken(token);
  const id = crypto.randomUUID();
  const createdAt = now.toISOString();
  const expiresAt = inviteExpiry(now);
  const link = inviteLink(env, token);

  await db
    .prepare(
      `INSERT INTO list_invites
         (id, list_id, invited_email, role, token_hash, invited_by, created_at, expires_at)
       VALUES (?, ?, ?, 'editor', ?, ?, ?, ?)`,
    )
    .bind(id, listId, email, tokenHash, actorId, createdAt, expiresAt)
    .run();

  const emailResult = await sendInvite(env, {
    email,
    listName: access.list.name,
    inviterName: await actorName(db, actorId),
    inviteUrl: link.url,
  });

  return {
    ok: true,
    invite: toRecord({
      id,
      list_id: listId,
      invited_email: email,
      expires_at: expiresAt,
      created_at: createdAt,
      accepted_at: null,
      revoked_at: null,
    }),
    invitePath: link.path,
    inviteUrl: link.url,
    ...emailResult,
  };
}

export async function listInvites(
  db: D1Database,
  actorId: string,
  listId: string,
): Promise<InviteListResult> {
  const access = await getListForUser(db, listId, actorId);

  if (!access.ok) {
    return { ok: false, reason: "not_found" };
  }

  if (access.list.role !== "owner") {
    return { ok: false, reason: "forbidden" };
  }

  const rows = await db
    .prepare(
      `SELECT id, list_id, invited_email, expires_at, created_at, accepted_at, revoked_at
       FROM list_invites
       WHERE list_id = ?
       ORDER BY created_at DESC`,
    )
    .bind(listId)
    .all<InviteRow>();

  return { ok: true, invites: rows.results.map(toRecord) };
}

export async function revokeInvite(
  db: D1Database,
  actorId: string,
  listId: string,
  inviteId: string,
): Promise<InviteMutationResult> {
  const access = await getListForUser(db, listId, actorId);

  if (!access.ok) {
    return { ok: false, reason: "not_found" };
  }

  if (access.list.role !== "owner") {
    return { ok: false, reason: "forbidden" };
  }

  const row = await db
    .prepare(
      "SELECT accepted_at FROM list_invites WHERE id = ? AND list_id = ?",
    )
    .bind(inviteId, listId)
    .first<{ accepted_at: string | null }>();

  if (!row) {
    return { ok: false, reason: "not_found" };
  }

  if (row.accepted_at) {
    return { ok: false, reason: "conflict" };
  }

  await db
    .prepare(
      "UPDATE list_invites SET revoked_at = ?, token_hash = token_hash WHERE id = ? AND list_id = ?",
    )
    .bind(new Date().toISOString(), inviteId, listId)
    .run();

  return { ok: true };
}

export async function resendInvite(
  db: D1Database,
  env: Env,
  actorId: string,
  listId: string,
  inviteId: string,
): Promise<InviteResult> {
  const access = await getListForUser(db, listId, actorId);

  if (!access.ok) {
    return { ok: false, reason: "not_found" };
  }

  if (access.list.role !== "owner") {
    return { ok: false, reason: "forbidden" };
  }

  const row = await db
    .prepare(
      `SELECT id, list_id, invited_email, expires_at, created_at, accepted_at, revoked_at
       FROM list_invites WHERE id = ? AND list_id = ?`,
    )
    .bind(inviteId, listId)
    .first<InviteRow>();

  if (!row) {
    return { ok: false, reason: "not_found" };
  }

  if (row.accepted_at) {
    return { ok: false, reason: "conflict" };
  }

  const token = generateInviteToken();
  const tokenHash = await hashInviteToken(token);
  const now = new Date();
  const createdAt = now.toISOString();
  const expiresAt = inviteExpiry(now);
  const link = inviteLink(env, token);

  await db
    .prepare(
      `UPDATE list_invites
       SET token_hash = ?, created_at = ?, expires_at = ?, revoked_at = NULL
       WHERE id = ? AND list_id = ?`,
    )
    .bind(tokenHash, createdAt, expiresAt, inviteId, listId)
    .run();

  const emailResult = await sendInvite(env, {
    email: row.invited_email,
    listName: access.list.name,
    inviterName: await actorName(db, actorId),
    inviteUrl: link.url,
  });

  return {
    ok: true,
    invite: toRecord({
      ...row,
      created_at: createdAt,
      expires_at: expiresAt,
      revoked_at: null,
    }),
    invitePath: link.path,
    inviteUrl: link.url,
    ...emailResult,
  };
}

export async function previewInvite(
  db: D1Database,
  token: string,
): Promise<PreviewResult> {
  const tokenHash = await hashInviteToken(token);
  const row = await db
    .prepare(
      `SELECT i.id, i.list_id, i.invited_email, i.expires_at, i.created_at,
              i.accepted_at, i.revoked_at, l.name AS list_name, u.display_name AS inviter_name
       FROM list_invites i
       JOIN lists l ON l.id = i.list_id
       LEFT JOIN users u ON u.id = i.invited_by
       WHERE i.token_hash = ?
       LIMIT 1`,
    )
    .bind(tokenHash)
    .first<InvitePreviewRow>();

  if (
    !row ||
    inviteStatus({
      expiresAt: row.expires_at,
      acceptedAt: row.accepted_at,
      revokedAt: row.revoked_at,
    }) !== "pending"
  ) {
    return { status: "invalid" };
  }

  return {
    status: "pending",
    listName: row.list_name,
    inviterName: row.inviter_name || "A teammate",
    expiresAt: row.expires_at,
  };
}

export async function acceptInvite(
  db: D1Database,
  userId: string,
  claims: EntraClaims,
  token: string,
): Promise<AcceptResult> {
  const tokenHash = await hashInviteToken(token);
  const row = await db
    .prepare(
      `SELECT i.id, i.list_id, i.invited_email, i.expires_at, i.created_at,
              i.accepted_at, i.revoked_at, l.name AS list_name
       FROM list_invites i
       JOIN lists l ON l.id = i.list_id
       WHERE i.token_hash = ?
       LIMIT 1`,
    )
    .bind(tokenHash)
    .first<InviteRow & { list_name: string }>();

  if (
    !row ||
    inviteStatus({
      expiresAt: row.expires_at,
      acceptedAt: row.accepted_at,
      revokedAt: row.revoked_at,
    }) !== "pending"
  ) {
    return { ok: false, reason: "invalid" };
  }

  if (claims.email && !emailMatches(claims.email, row.invited_email)) {
    return { ok: false, reason: "email_mismatch", email: row.invited_email };
  }

  const now = new Date().toISOString();

  await db.batch([
    db
      .prepare(
        `INSERT INTO list_members (list_id, user_id, role)
         VALUES (?, ?, 'editor')
         ON CONFLICT(list_id, user_id) DO UPDATE SET
           role = CASE WHEN list_members.role = 'owner' THEN 'owner' ELSE 'editor' END`,
      )
      .bind(row.list_id, userId),
    db
      .prepare(
        `UPDATE list_invites
         SET accepted_at = ?, accepted_by = ?
         WHERE id = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?`,
      )
      .bind(now, userId, row.id, now),
  ]);

  const membership = await db
    .prepare("SELECT role FROM list_members WHERE list_id = ? AND user_id = ?")
    .bind(row.list_id, userId)
    .first<{ role: "owner" | "editor" }>();

  return {
    ok: true,
    list: { id: row.list_id, name: row.list_name },
    role: membership?.role ?? "editor",
  };
}

export async function meInvites(
  db: D1Database,
  email: string | null,
): Promise<
  Array<{
    id: string;
    listName: string;
    inviterName: string;
    expiresAt: string;
  }>
> {
  if (!email) {
    return [];
  }

  const rows = await db
    .prepare(
      `SELECT i.id, i.expires_at, l.name AS list_name, u.display_name AS inviter_name
       FROM list_invites i
       JOIN lists l ON l.id = i.list_id
       LEFT JOIN users u ON u.id = i.invited_by
       WHERE i.invited_email = ?
         AND i.accepted_at IS NULL
         AND i.revoked_at IS NULL
         AND i.expires_at > ?
       ORDER BY i.created_at DESC`,
    )
    .bind(normalizeEmail(email), new Date().toISOString())
    .all<{ id: string; expires_at: string; list_name: string; inviter_name: string | null }>();

  return rows.results.map((row) => ({
    id: row.id,
    listName: row.list_name,
    inviterName: row.inviter_name || "A teammate",
    expiresAt: row.expires_at,
  }));
}
