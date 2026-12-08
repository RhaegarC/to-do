import {
  canLeaveList,
  canManageMembers,
  type ListRole,
} from "../../shared/roles";
import { getListForUser } from "../lists/service";

export type MemberRecord = {
  userId: string;
  displayName: string;
  email: string | null;
  role: ListRole;
  joinedAt: string;
};

export type MembersResult =
  | { ok: true; members: MemberRecord[] }
  | { ok: false; reason: "not_found" };

export type MemberMutationResult =
  | { ok: true; member: MemberRecord }
  | { ok: false; reason: "not_found" | "forbidden" | "invalid" };

export type MemberDeleteResult =
  | { ok: true }
  | { ok: false; reason: "not_found" | "forbidden" | "invalid" };

type MemberRow = {
  user_id: string;
  display_name: string;
  email: string | null;
  role: string;
  joined_at: string;
};

function role(value: string): ListRole {
  if (value === "owner" || value === "editor" || value === "viewer") {
    return value;
  }

  throw new Error("invalid_list_role");
}

function toMember(row: MemberRow): MemberRecord {
  return {
    userId: row.user_id,
    displayName: row.display_name,
    email: row.email,
    role: role(row.role),
    joinedAt: row.joined_at,
  };
}

async function memberRow(
  db: D1Database,
  listId: string,
  userId: string,
): Promise<MemberRow | null> {
  return db
    .prepare(
      `SELECT u.id AS user_id, u.display_name, u.email, m.role, m.joined_at
       FROM list_members m
       JOIN users u ON u.id = m.user_id
       WHERE m.list_id = ? AND m.user_id = ?`,
    )
    .bind(listId, userId)
    .first<MemberRow>();
}

async function allMembers(db: D1Database, listId: string): Promise<MemberRecord[]> {
  const rows = await db
    .prepare(
      `SELECT u.id AS user_id, u.display_name, u.email, m.role, m.joined_at
       FROM list_members m
       JOIN users u ON u.id = m.user_id
       WHERE m.list_id = ?
       ORDER BY CASE m.role WHEN 'owner' THEN 0 ELSE 1 END, m.joined_at ASC, u.display_name ASC`,
    )
    .bind(listId)
    .all<MemberRow>();

  return rows.results.map(toMember);
}

export async function listMembers(
  db: D1Database,
  userId: string,
  listId: string,
): Promise<MembersResult> {
  const access = await getListForUser(db, listId, userId);

  if (!access.ok) {
    return { ok: false, reason: "not_found" };
  }

  return { ok: true, members: await allMembers(db, listId) };
}

export async function changeMemberRole(
  db: D1Database,
  actorId: string,
  listId: string,
  targetId: string,
  nextRole: "editor" | "viewer",
): Promise<MemberMutationResult> {
  const access = await getListForUser(db, listId, actorId);

  if (!access.ok) {
    return { ok: false, reason: "not_found" };
  }

  if (!canManageMembers(access.list.role)) {
    return { ok: false, reason: "forbidden" };
  }

  const target = await memberRow(db, listId, targetId);

  if (!target) {
    return { ok: false, reason: "not_found" };
  }

  if (target.role === "owner" || target.user_id === actorId) {
    return { ok: false, reason: "invalid" };
  }

  await db
    .prepare("UPDATE list_members SET role = ? WHERE list_id = ? AND user_id = ?")
    .bind(nextRole, listId, targetId)
    .run();

  const updated = await memberRow(db, listId, targetId);

  if (!updated) {
    return { ok: false, reason: "not_found" };
  }

  return { ok: true, member: toMember(updated) };
}

export async function removeMember(
  db: D1Database,
  actorId: string,
  listId: string,
  targetId: string,
): Promise<MemberDeleteResult> {
  const access = await getListForUser(db, listId, actorId);

  if (!access.ok) {
    return { ok: false, reason: "not_found" };
  }

  if (!canManageMembers(access.list.role)) {
    return { ok: false, reason: "forbidden" };
  }

  const target = await memberRow(db, listId, targetId);

  if (!target) {
    return { ok: false, reason: "not_found" };
  }

  if (target.role === "owner" || target.user_id === actorId) {
    return { ok: false, reason: "invalid" };
  }

  await db
    .prepare("DELETE FROM list_members WHERE list_id = ? AND user_id = ?")
    .bind(listId, targetId)
    .run();

  return { ok: true };
}

export async function leaveList(
  db: D1Database,
  userId: string,
  listId: string,
): Promise<MemberDeleteResult> {
  const access = await getListForUser(db, listId, userId);

  if (!access.ok) {
    return { ok: false, reason: "not_found" };
  }

  if (!canLeaveList(access.list.role)) {
    return { ok: false, reason: "invalid" };
  }

  await db
    .prepare("DELETE FROM list_members WHERE list_id = ? AND user_id = ?")
    .bind(listId, userId)
    .run();

  return { ok: true };
}

export async function transferOwnership(
  db: D1Database,
  actorId: string,
  listId: string,
  targetId: string,
): Promise<MembersResult | { ok: false; reason: "not_found" | "forbidden" | "invalid" }> {
  const access = await getListForUser(db, listId, actorId);

  if (!access.ok) {
    return { ok: false, reason: "not_found" };
  }

  if (!canManageMembers(access.list.role)) {
    return { ok: false, reason: "forbidden" };
  }

  if (targetId === actorId) {
    return { ok: false, reason: "invalid" };
  }

  const target = await memberRow(db, listId, targetId);

  if (!target) {
    return { ok: false, reason: "not_found" };
  }

  if (target.role === "owner") {
    return { ok: false, reason: "invalid" };
  }

  const now = new Date().toISOString();

  // Demote the current owner first so the one-owner partial unique index holds
  // at every statement boundary. The batch is atomic.
  await db.batch([
    db
      .prepare(
        "UPDATE list_members SET role = 'editor' WHERE list_id = ? AND user_id = ? AND role = 'owner'",
      )
      .bind(listId, actorId),
    db
      .prepare(
        "UPDATE list_members SET role = 'owner' WHERE list_id = ? AND user_id = ?",
      )
      .bind(listId, targetId),
    db
      .prepare(
        "UPDATE lists SET owner_user_id = ?, version = version + 1, updated_at = ? WHERE id = ?",
      )
      .bind(targetId, now, listId),
  ]);

  return { ok: true, members: await allMembers(db, listId) };
}
