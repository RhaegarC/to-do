export type RateCounterResult =
  | { allowed: true }
  | { allowed: false; retryAfterSeconds: number };

/**
 * Durable fixed-window counter. The key includes the window bucket, so a new
 * window starts a new row; stale rows are pruned opportunistically.
 */
export async function consumeRateLimit(
  db: D1Database,
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): Promise<RateCounterResult> {
  const windowStart = Math.floor(now / windowMs) * windowMs;
  const bucketKey = `${key}:${windowStart}`;
  const cutoff = now - 60 * 60_000;
  const [, result] = await db.batch([
    db
      .prepare(
        `INSERT INTO rate_limit_counters (key, window_start, count)
         VALUES (?, ?, 1)
         ON CONFLICT(key) DO UPDATE SET count = count + 1`,
      )
      .bind(bucketKey, windowStart),
    db
      .prepare("SELECT count FROM rate_limit_counters WHERE key = ?")
      .bind(bucketKey),
    db
      .prepare("DELETE FROM rate_limit_counters WHERE window_start < ?")
      .bind(cutoff),
  ]);
  const row = (result.results as Array<{ count: number }>)[0];

  if ((row?.count ?? limit + 1) <= limit) {
    return { allowed: true };
  }

  return {
    allowed: false,
    retryAfterSeconds: Math.max(1, Math.ceil((windowStart + windowMs - now) / 1000)),
  };
}
