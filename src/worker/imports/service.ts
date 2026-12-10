import {
  IMPORT_JOB_KEEP_LATEST,
  IMPORT_JOB_RETENTION_DAYS,
  TICK_LOCK_STALE_MS,
  graphTokenExpired,
  isActiveImportStatus,
  parseImportCounts,
  type ImportJobStatus,
} from "../../shared/imports";
import type { ImportJobRecord, ImportProcessor, TickOutcome } from "./processor";

export type ImportJobView = ImportJobRecord;

type ImportJobRow = {
  id: string;
  user_id: string;
  status: string;
  include_shared: number;
  phase: string;
  cursor: string | null;
  tick_lock: string | null;
  counts: string;
  summary: string | null;
  error: string | null;
  started_at: string;
  updated_at: string;
  completed_at: string | null;
};

export type StartJobResult =
  | { ok: true; job: ImportJobView }
  | { ok: false; reason: "conflict" };

export type JobResult = { ok: true; job: ImportJobView } | { ok: false; reason: "not_found" };

export type CancelResult =
  | { ok: true }
  | { ok: false; reason: "not_found" | "conflict" };

export type TickResult =
  | { ok: true; result: TickOutcome & { done?: boolean } }
  | { ok: false; reason: "not_found" | "conflict" };

function parseSummary(value: string | null): Record<string, unknown> | null {
  if (!value) {
    return null;
  }

  try {
    return JSON.parse(value) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function status(value: string): ImportJobStatus {
  if (
    value === "running" ||
    value === "paused" ||
    value === "completed" ||
    value === "failed" ||
    value === "cancelled"
  ) {
    return value;
  }

  throw new Error("invalid_import_status");
}

function toJob(row: ImportJobRow): ImportJobView {
  return {
    id: row.id,
    userId: row.user_id,
    status: status(row.status),
    includeShared: row.include_shared === 1,
    phase: row.phase,
    cursor: row.cursor,
    counts: parseImportCounts(row.counts),
    summary: parseSummary(row.summary),
    error: row.error,
    startedAt: row.started_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  };
}

async function jobForUser(
  db: D1Database,
  jobId: string,
  userId: string,
): Promise<ImportJobView | null> {
  const row = await db
    .prepare("SELECT * FROM import_jobs WHERE id = ? AND user_id = ?")
    .bind(jobId, userId)
    .first<ImportJobRow>();

  return row ? toJob(row) : null;
}

export async function pruneImportJobs(
  db: D1Database,
  userId: string,
  now = new Date(),
): Promise<void> {
  const cutoff = new Date(
    now.getTime() - IMPORT_JOB_RETENTION_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();

  await db
    .prepare(
      `DELETE FROM import_jobs
       WHERE user_id = ?
         AND status IN ('completed', 'failed', 'cancelled')
         AND (
           started_at < ?
           OR id NOT IN (
             SELECT id FROM import_jobs
             WHERE user_id = ?
             ORDER BY started_at DESC
             LIMIT ?
           )
         )`,
    )
    .bind(userId, cutoff, userId, IMPORT_JOB_KEEP_LATEST)
    .run();
}

export async function startImport(
  db: D1Database,
  userId: string,
  includeShared: boolean,
): Promise<StartJobResult> {
  const active = await db
    .prepare(
      "SELECT id FROM import_jobs WHERE user_id = ? AND status IN ('running', 'paused') LIMIT 1",
    )
    .bind(userId)
    .first<{ id: string }>();

  if (active) {
    return { ok: false, reason: "conflict" };
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  try {
    await db
      .prepare(
        `INSERT INTO import_jobs
           (id, user_id, status, include_shared, phase, cursor, counts, started_at, updated_at)
         VALUES (?, ?, 'running', ?, 'lists', NULL, '{}', ?, ?)`,
      )
      .bind(id, userId, includeShared ? 1 : 0, now, now)
      .run();
  } catch {
    return { ok: false, reason: "conflict" };
  }

  await pruneImportJobs(db, userId);
  const job = await jobForUser(db, id, userId);

  if (!job) {
    throw new Error("import_job_readback_failed");
  }

  return { ok: true, job };
}

export async function listImportJobs(
  db: D1Database,
  userId: string,
): Promise<ImportJobView[]> {
  const rows = await db
    .prepare(
      `SELECT * FROM import_jobs
       WHERE user_id = ?
       ORDER BY started_at DESC
       LIMIT ?`,
    )
    .bind(userId, IMPORT_JOB_KEEP_LATEST)
    .all<ImportJobRow>();

  return rows.results.map(toJob);
}

export async function getImportJob(
  db: D1Database,
  userId: string,
  jobId: string,
): Promise<JobResult> {
  const job = await jobForUser(db, jobId, userId);

  return job ? { ok: true, job } : { ok: false, reason: "not_found" };
}

export async function cancelImport(
  db: D1Database,
  userId: string,
  jobId: string,
): Promise<CancelResult> {
  const job = await jobForUser(db, jobId, userId);

  if (!job) {
    return { ok: false, reason: "not_found" };
  }

  if (!isActiveImportStatus(job.status)) {
    return { ok: false, reason: "conflict" };
  }

  const now = new Date().toISOString();
  await db
    .prepare(
      `UPDATE import_jobs
       SET status = 'cancelled', tick_lock = NULL, completed_at = ?, updated_at = ?
       WHERE id = ? AND user_id = ? AND status IN ('running', 'paused')`,
    )
    .bind(now, now, jobId, userId)
    .run();
  await pruneImportJobs(db, userId);

  return { ok: true };
}

async function finishTick(
  db: D1Database,
  jobId: string,
  outcome: TickOutcome,
  cursor: string | null,
  now: string,
): Promise<void> {
  const counts = JSON.stringify(outcome.counts);
  const completedAt =
    outcome.status === "completed" || outcome.status === "failed" ? now : null;
  const summary = outcome.status === "completed" ? JSON.stringify(outcome.summary) : null;
  const error =
    outcome.status === "failed"
      ? outcome.error
      : outcome.status === "paused"
        ? outcome.reason
        : outcome.status === "token_expired"
          ? "token_expired"
          : null;

  const statusValue =
    outcome.status === "running"
      ? "running"
      : outcome.status === "completed"
        ? "completed"
        : outcome.status === "failed"
          ? "failed"
          : "paused";

  await db
    .prepare(
      `UPDATE import_jobs
       SET status = ?, phase = ?, cursor = ?, counts = ?, summary = ?, error = ?,
           tick_lock = NULL, completed_at = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(
      statusValue,
      outcome.phase,
      outcome.status === "completed" ? null : cursor,
      counts,
      summary,
      error,
      completedAt,
      now,
      jobId,
    )
    .run();
}

export async function tickImport(
  db: D1Database,
  processor: ImportProcessor,
  graph: Parameters<ImportProcessor>[0]["graph"],
  userId: string,
  jobId: string,
  graphToken: string,
  cursorOverride: string | null = null,
  bucket?: R2Bucket,
): Promise<TickResult> {
  const job = await jobForUser(db, jobId, userId);

  if (!job) {
    return { ok: false, reason: "not_found" };
  }

  if (!isActiveImportStatus(job.status)) {
    return { ok: false, reason: "conflict" };
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const lock = `${nowIso}:${crypto.randomUUID()}`;
  const staleCutoff = new Date(now.getTime() - TICK_LOCK_STALE_MS).toISOString();
  const acquired = await db
    .prepare(
      `UPDATE import_jobs
       SET tick_lock = ?, updated_at = ?
       WHERE id = ? AND user_id = ?
         AND status IN ('running', 'paused')
         AND (tick_lock IS NULL OR tick_lock < ?)`,
    )
    .bind(lock, nowIso, jobId, userId, staleCutoff)
    .run();

  if ((acquired.meta.changes ?? 0) === 0) {
    return { ok: false, reason: "conflict" };
  }

  if (graphTokenExpired(graphToken, now.getTime())) {
    await finishTick(
      db,
      jobId,
      {
        status: "token_expired",
        phase: job.phase,
        cursor: job.cursor,
        counts: job.counts,
      },
      job.cursor,
      nowIso,
    );

    return {
      ok: true,
      result: {
        status: "token_expired",
        phase: job.phase,
        cursor: job.cursor,
        counts: job.counts,
      },
    };
  }

  let outcome: TickOutcome;

  try {
    outcome = await processor({
      db,
      job,
      graph,
      graphToken,
      cursor: cursorOverride ?? job.cursor,
      bucket,
    });
  } catch {
    outcome = {
      status: "failed",
      phase: job.phase,
      cursor: cursorOverride ?? job.cursor,
      counts: job.counts,
      error: "processor_error",
    };
  }

  const cursor = outcome.cursor ?? cursorOverride ?? job.cursor;
  await finishTick(db, jobId, outcome, cursor, nowIso);
  await pruneImportJobs(db, userId, now);

  if (outcome.status === "completed") {
    return {
      ok: true,
      result: {
        ...outcome,
        phase: outcome.phase,
        cursor: null,
        counts: outcome.counts,
        done: true,
      },
    };
  }

  if (outcome.status === "running") {
    return { ok: true, result: { ...outcome, cursor, done: false } };
  }

  if (outcome.status === "paused") {
    return { ok: true, result: { ...outcome, cursor, counts: outcome.counts } };
  }

  if (outcome.status === "token_expired") {
    return { ok: true, result: { ...outcome, cursor } };
  }

  return { ok: true, result: { ...outcome, cursor, done: true } };
}
