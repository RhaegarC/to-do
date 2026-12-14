import { listMembers, type MemberRecord } from "../sharing/service";

export const BACKUP_DISCLOSURE =
  "Deleting your account is permanent. Microsoft Entra sign-in is not deleted. D1 Time Travel backups may retain deleted data for up to 30 days and are not used to resurrect accounts.";

export type OwnedSharedList = {
  id: string;
  name: string;
  members: MemberRecord[];
};

export type DeletionPreflight = {
  blocked: boolean;
  ownedSharedLists: OwnedSharedList[];
  disclosure: string;
};

export type DeleteAccountResult =
  | { ok: true }
  | {
      ok: false;
      reason: "blocked";
      ownedSharedLists: OwnedSharedList[];
    };

export async function deletionPreflight(
  db: D1Database,
  userId: string,
): Promise<DeletionPreflight> {
  const rows = await db
    .prepare(
      `SELECT l.id, l.name
       FROM lists l
       WHERE l.owner_user_id = ?
         AND (SELECT COUNT(*) FROM list_members m WHERE m.list_id = l.id) > 1
       ORDER BY l.sort_key ASC, l.created_at ASC`,
    )
    .bind(userId)
    .all<{ id: string; name: string }>();
  const ownedSharedLists: OwnedSharedList[] = [];

  for (const row of rows.results) {
    const members = await listMembers(db, userId, row.id);

    ownedSharedLists.push({
      id: row.id,
      name: row.name,
      members: members.ok ? members.members : [],
    });
  }

  return {
    blocked: ownedSharedLists.length > 0,
    ownedSharedLists,
    disclosure: BACKUP_DISCLOSURE,
  };
}

export async function deleteAccount(
  db: D1Database,
  userId: string,
  bucket?: R2Bucket,
): Promise<DeleteAccountResult> {
  const preflight = await deletionPreflight(db, userId);

  if (preflight.blocked) {
    return {
      ok: false,
      reason: "blocked",
      ownedSharedLists: preflight.ownedSharedLists,
    };
  }

  const user = await db
    .prepare("SELECT email FROM users WHERE id = ?")
    .bind(userId)
    .first<{ email: string | null }>();

  if (!user) {
    return { ok: true };
  }

  const r2Keys = bucket
    ? (
        await db
          .prepare(
            `SELECT a.r2_key
             FROM attachments a
             JOIN tasks t ON t.id = a.task_id
             JOIN lists l ON l.id = t.list_id
             WHERE l.owner_user_id = ?
               AND (SELECT COUNT(*) FROM list_members m WHERE m.list_id = l.id) = 1`,
          )
          .bind(userId)
          .all<{ r2_key: string }>()
      ).results.map((row) => row.r2_key)
    : [];

  // Remove invitations involving the account before the user row disappears.
  // The FKs would null invited_by/accepted_by, but the data must not survive.
  const inviteStatements: D1PreparedStatement[] = [
    db
      .prepare("DELETE FROM list_invites WHERE invited_by = ? OR accepted_by = ?")
      .bind(userId, userId),
  ];

  if (user.email) {
    inviteStatements.push(
      db
        .prepare("DELETE FROM list_invites WHERE lower(invited_email) = lower(?)")
        .bind(user.email),
    );
  }

  // Personal lists, settings, memberships, My Day, import artifacts, and
  // owned attachments cascade from the user row. Attribution in other people's
  // shared lists is nulled by the FK actions and rendered as "Deleted user".
  inviteStatements.push(
    db
      .prepare("DELETE FROM rate_limit_counters WHERE key LIKE ?")
      .bind(`%:${userId}:%`),
  );
  inviteStatements.push(db.prepare("DELETE FROM users WHERE id = ?").bind(userId));

  await db.batch(inviteStatements);

  if (bucket && r2Keys.length) {
    await bucket.delete(r2Keys).catch(() => undefined);
  }

  return { ok: true };
}
