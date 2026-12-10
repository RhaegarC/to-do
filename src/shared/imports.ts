export const IMPORT_JOB_RETENTION_DAYS = 30;
export const IMPORT_JOB_KEEP_LATEST = 10;
export const TICK_LOCK_STALE_MS = 2 * 60_000;

export type ImportJobStatus = "running" | "paused" | "completed" | "failed" | "cancelled";

export type ImportCounts = Record<string, number>;

export type TombstoneEntityType =
  | "list"
  | "task"
  | "step"
  | "attachment"
  | "linked_resource";

export function isActiveImportStatus(status: string): boolean {
  return status === "running" || status === "paused";
}

export function graphTokenExpired(token: string, now = Date.now()): boolean {
  const parts = token.split(".");

  if (parts.length < 2) {
    return false;
  }

  try {
    const payload = JSON.parse(
      atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")),
    ) as { exp?: number };

    return typeof payload.exp === "number" && payload.exp * 1000 <= now;
  } catch {
    return false;
  }
}

export function parseImportCounts(value: string | null): ImportCounts {
  if (!value) {
    return {};
  }

  try {
    const parsed = JSON.parse(value) as Record<string, unknown>;

    return Object.fromEntries(
      Object.entries(parsed).filter(
        (entry): entry is [string, number] => typeof entry[1] === "number",
      ),
    );
  } catch {
    return {};
  }
}
