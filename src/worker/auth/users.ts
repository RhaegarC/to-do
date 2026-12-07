import type { EntraClaims } from "./types";

type UserRow = {
  id: string;
  email: string | null;
  display_name: string;
};

type SettingsRow = {
  time_zone: string;
  theme: string;
  first_day_of_week: number;
  default_list_id: string | null;
};

export async function ensureUser(db: D1Database, claims: EntraClaims) {
  const now = new Date().toISOString();
  const email = (claims.email ?? claims.preferred_username ?? null)?.toLowerCase() ?? null;
  const displayName = claims.name?.trim() || claims.preferred_username || "Microsoft user";
  const candidateId = crypto.randomUUID();

  const user = await db
    .prepare(
      `INSERT INTO users (id, entra_tid, entra_oid, email, display_name, last_seen_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(entra_tid, entra_oid) DO UPDATE SET
         email = excluded.email,
         display_name = excluded.display_name,
         last_seen_at = excluded.last_seen_at,
         updated_at = excluded.updated_at
       RETURNING id, email, display_name`,
    )
    .bind(candidateId, claims.tid, claims.oid, email, displayName, now, now)
    .first<UserRow>();

  if (!user) {
    throw new Error("user_upsert_failed");
  }

  await db
    .prepare("INSERT OR IGNORE INTO user_settings (user_id) VALUES (?)")
    .bind(user.id)
    .run();

  const settings = await db
    .prepare(
      "SELECT time_zone, theme, first_day_of_week, default_list_id FROM user_settings WHERE user_id = ?",
    )
    .bind(user.id)
    .first<SettingsRow>();

  return {
    user: {
      id: user.id,
      email: user.email,
      displayName: user.display_name,
    },
    settings: {
      timeZone: settings?.time_zone ?? "UTC",
      theme: settings?.theme ?? "system",
      firstDayOfWeek: settings?.first_day_of_week ?? 0,
      defaultListId: settings?.default_list_id ?? null,
    },
  };
}
