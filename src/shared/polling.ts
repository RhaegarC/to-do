export const POLL_INTERVAL_MS = 12_000;
export const IDLE_TIMEOUT_MS = 5 * 60_000;
export const MAX_POLL_DELAY_MS = 60_000;

export type TaskSnapshotFields = {
  listUpdatedAt: string;
  taskCount: number;
  taskUpdatedAt: string | null;
  stepCount: number;
  stepUpdatedAt: string | null;
  myDayCount: number;
  myDayUpdatedAt: string | null;
  attachmentCount: number;
  attachmentUpdatedAt: string | null;
};

export function buildSnapshotSource(snapshot: TaskSnapshotFields): string {
  return [
    snapshot.listUpdatedAt,
    snapshot.taskCount,
    snapshot.taskUpdatedAt ?? "",
    snapshot.stepCount,
    snapshot.stepUpdatedAt ?? "",
    snapshot.myDayCount,
    snapshot.myDayUpdatedAt ?? "",
    snapshot.attachmentCount,
    snapshot.attachmentUpdatedAt ?? "",
  ].join("|");
}

export function etagMatches(header: string | null, etag: string): boolean {
  if (!header) {
    return false;
  }

  return header
    .split(",")
    .map((value) => value.trim().replace(/^W\//, ""))
    .some((value) => value === etag);
}

export function nextPollDelay(failures: number): number {
  const exponent = Math.min(Math.max(failures, 0), 3);
  return Math.min(POLL_INTERVAL_MS * 2 ** exponent, MAX_POLL_DELAY_MS);
}

export function isIdle(lastInteractionAt: number, now: number): boolean {
  return now - lastInteractionAt >= IDLE_TIMEOUT_MS;
}
