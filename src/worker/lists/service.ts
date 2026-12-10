import {
  nextSortKey,
  resolveDefaultAfterDelete,
  shouldBecomeDefault,
} from "../../shared/lists";
import { canManageList, isListRole, type ListRole } from "../../shared/roles";
import { tombstoneImportedList } from "../imports/tombstones";

export type { ListRole } from "../../shared/roles";

export type ListRecord = {
  id: string;
  name: string;
  sortKey: string;
  isDefault: boolean;
  role: ListRole;
  memberCount: number;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type ListResult =
  | { ok: true; list: ListRecord }
  | { ok: false; reason: "not_found" }
  | { ok: false; reason: "forbidden" }
  | { ok: false; reason: "conflict" }
  | { ok: false; reason: "stale"; current: ListRecord };

export type ListAccessResult =
  | { ok: true; list: ListRecord }
  | { ok: false; reason: "not_found" };

export type DeleteListResult =
  | { ok: true }
  | { ok: false; reason: "not_found" | "forbidden" };

export type CreateListInput = {
  id?: string;
  name: string;
  sortKey?: string;
  isDefault?: boolean;
};

export type UpdateListInput = {
  expectedVersion: number;
  name?: string;
  sortKey?: string;
  isDefault?: boolean;
};

type ListRow = {
  id: string;
  name: string;
  sort_key: string;
  is_default: number;
  version: number;
  created_at: string;
  updated_at: string;
  role: string;
  member_count: number;
};

function role(value: string): ListRole {
  if (isListRole(value)) {
    return value;
  }

  throw new Error("invalid_list_role");
}

function toListRecord(row: ListRow): ListRecord {
  return {
    id: row.id,
    name: row.name,
    sortKey: row.sort_key,
    isDefault: row.is_default === 1,
    role: role(row.role),
    memberCount: row.member_count,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const LIST_SELECT = `
  SELECT l.id, l.name, l.sort_key, l.is_default, l.version, l.created_at, l.updated_at,
         m.role,
         (SELECT COUNT(*) FROM list_members m2 WHERE m2.list_id = l.id) AS member_count
  FROM lists l
  JOIN list_members m ON m.list_id = l.id
`;

async function listForMember(
  db: D1Database,
  listId: string,
  userId: string,
): Promise<ListRecord | null> {
  const row = await db
    .prepare(`${LIST_SELECT} WHERE l.id = ? AND m.user_id = ?`)
    .bind(listId, userId)
    .first<ListRow>();

  return row ? toListRecord(row) : null;
}

export async function getListsForUser(db: D1Database, userId: string): Promise<ListRecord[]> {
  const rows = await db
    .prepare(`${LIST_SELECT} WHERE m.user_id = ? ORDER BY l.sort_key ASC, l.created_at ASC, l.id ASC`)
    .bind(userId)
    .all<ListRow>();

  return rows.results.map(toListRecord);
}

/** Any member may read a list; a non-member gets the same answer as a missing list. */
export async function getListForUser(
  db: D1Database,
  listId: string,
  userId: string,
): Promise<ListAccessResult> {
  const list = await listForMember(db, listId, userId);

  return list ? { ok: true, list } : { ok: false, reason: "not_found" };
}

export async function createList(
  db: D1Database,
  userId: string,
  input: CreateListInput,
): Promise<ListResult> {
  const listId = input.id ?? crypto.randomUUID();

  const existing = await db
    .prepare("SELECT id FROM lists WHERE id = ?")
    .bind(listId)
    .first<{ id: string }>();

  if (existing) {
    return { ok: false, reason: "conflict" };
  }

  const last = await db
    .prepare(
      `SELECT l.sort_key
       FROM lists l
       JOIN list_members m ON m.list_id = l.id
       WHERE m.user_id = ?
       ORDER BY l.sort_key DESC
       LIMIT 1`,
    )
    .bind(userId)
    .first<{ sort_key: string }>();

  const settings = await db
    .prepare("SELECT default_list_id FROM user_settings WHERE user_id = ?")
    .bind(userId)
    .first<{ default_list_id: string | null }>();

  const sortKey = input.sortKey ?? nextSortKey(last?.sort_key ?? null);
  const makeDefault = shouldBecomeDefault(
    input.isDefault,
    settings?.default_list_id ?? null,
  );
  const now = new Date().toISOString();

  const statements: D1PreparedStatement[] = [];

  if (makeDefault) {
    statements.push(
      db
        .prepare(
          "UPDATE lists SET is_default = 0, updated_at = ? WHERE owner_user_id = ? AND is_default = 1",
        )
        .bind(now, userId),
    );
  }

  statements.push(
    db
      .prepare(
        `INSERT INTO lists
           (id, owner_user_id, name, sort_key, is_default, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
      )
      .bind(listId, userId, input.name.trim(), sortKey, makeDefault ? 1 : 0, now, now),
    db
      .prepare("INSERT INTO list_members (list_id, user_id, role) VALUES (?, ?, 'owner')")
      .bind(listId, userId),
  );

  if (makeDefault) {
    statements.push(
      db
        .prepare(
          `INSERT INTO user_settings (user_id, default_list_id, updated_at)
           VALUES (?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET
             default_list_id = excluded.default_list_id,
             updated_at = excluded.updated_at`,
        )
        .bind(userId, listId, now),
    );
  }

  // D1 batch is atomic: either the list, its owner membership, and any default
  // settings update all land, or none do.
  await db.batch(statements);

  const created = await listForMember(db, listId, userId);

  if (!created) {
    throw new Error("list_create_readback_failed");
  }

  return { ok: true, list: created };
}

export async function updateList(
  db: D1Database,
  userId: string,
  listId: string,
  input: UpdateListInput,
): Promise<ListResult> {
  const access = await getListForUser(db, listId, userId);

  if (!access.ok) {
    return access;
  }

  if (!canManageList(access.list.role)) {
    return { ok: false, reason: "forbidden" };
  }

  if (access.list.version !== input.expectedVersion) {
    return { ok: false, reason: "stale", current: access.list };
  }

  const now = new Date().toISOString();
  const assignments = ["version = version + 1", "updated_at = ?"];
  const values: (string | number)[] = [now];

  if (input.name !== undefined) {
    assignments.push("name = ?");
    values.push(input.name.trim());
  }

  if (input.sortKey !== undefined) {
    assignments.push("sort_key = ?");
    values.push(input.sortKey);
  }

  if (input.isDefault !== undefined) {
    assignments.push("is_default = ?");
    values.push(input.isDefault ? 1 : 0);
  }

  // The guarded update runs before any default-list side effects, so a stale
  // version cannot clear the user's default while reporting a conflict.
  const updateResult = await db
    .prepare(
      `UPDATE lists
       SET ${assignments.join(", ")}
       WHERE id = ? AND version = ?`,
    )
    .bind(...values, listId, input.expectedVersion)
    .run();

  if ((updateResult.meta.changes ?? 0) === 0) {
    const current = await listForMember(db, listId, userId);

    return current
      ? { ok: false, reason: "stale", current }
      : { ok: false, reason: "not_found" };
  }

  const sideEffects: D1PreparedStatement[] = [];

  if (input.isDefault === true) {
    sideEffects.push(
      db
        .prepare(
          "UPDATE lists SET is_default = 0, updated_at = ? WHERE owner_user_id = ? AND id <> ? AND is_default = 1",
        )
        .bind(now, userId, listId),
      db
        .prepare(
          `INSERT INTO user_settings (user_id, default_list_id, updated_at)
           VALUES (?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET
             default_list_id = excluded.default_list_id,
             updated_at = excluded.updated_at`,
        )
        .bind(userId, listId, now),
    );
  } else if (input.isDefault === false) {
    sideEffects.push(
      db
        .prepare(
          "UPDATE user_settings SET default_list_id = NULL, updated_at = ? WHERE user_id = ? AND default_list_id = ?",
        )
        .bind(now, userId, listId),
    );
  }

  if (sideEffects.length) {
    await db.batch(sideEffects);
  }

  const updated = await listForMember(db, listId, userId);

  if (!updated) {
    return { ok: false, reason: "not_found" };
  }

  return { ok: true, list: updated };
}

export async function deleteList(
  db: D1Database,
  userId: string,
  listId: string,
  bucket?: R2Bucket,
): Promise<DeleteListResult> {
  const access = await getListForUser(db, listId, userId);

  if (!access.ok) {
    return access;
  }

  if (!canManageList(access.list.role)) {
    return { ok: false, reason: "forbidden" };
  }

  // The list's children cascade in D1. Clearing the settings default before the
  // delete keeps the invariant explicit; the FK also uses ON DELETE SET NULL.
  const now = new Date().toISOString();
  const settings = await db
    .prepare("SELECT default_list_id FROM user_settings WHERE user_id = ?")
    .bind(userId)
    .first<{ default_list_id: string | null }>();
  const defaultListId = settings?.default_list_id ?? null;
  const nextDefaultListId = resolveDefaultAfterDelete(listId, defaultListId);
  const statements: D1PreparedStatement[] = [];

  if (defaultListId !== nextDefaultListId) {
    statements.push(
      db
        .prepare(
          "UPDATE user_settings SET default_list_id = ?, updated_at = ? WHERE user_id = ?",
        )
        .bind(nextDefaultListId, now, userId),
    );
  }

  const r2Keys = bucket
    ? (
        await db
          .prepare(
            `SELECT a.r2_key
             FROM attachments a
             JOIN tasks t ON t.id = a.task_id
             WHERE t.list_id = ?`,
          )
          .bind(listId)
          .all<{ r2_key: string }>()
      ).results.map((row) => row.r2_key)
    : [];

  await tombstoneImportedList(db, userId, listId);

  statements.push(db.prepare("DELETE FROM lists WHERE id = ?").bind(listId));

  await db.batch(statements);

  if (bucket && r2Keys.length) {
    await bucket.delete(r2Keys).catch(() => undefined);
  }

  // Attachments under this list would be removed from R2 here once feature 16
  // introduces them; there are no attachment rows or R2 objects before then.

  return { ok: true };
}
