import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { consumeRateLimit } from "../../worker/http/rate-counter";

describe("durable rate counters against real local D1", () => {
  it("enforces a fixed window and reports Retry-After", async () => {
    const now = 1_800_000_000_000;
    const key = `test:${crypto.randomUUID()}`;

    expect(await consumeRateLimit(env.DB, key, 2, 60_000, now)).toEqual({ allowed: true });
    expect(await consumeRateLimit(env.DB, key, 2, 60_000, now + 1)).toEqual({
      allowed: true,
    });
    expect(await consumeRateLimit(env.DB, key, 2, 60_000, now + 2)).toMatchObject({
      allowed: false,
      retryAfterSeconds: expect.any(Number),
    });

    expect(await consumeRateLimit(env.DB, key, 2, 60_000, now + 60_000)).toEqual({
      allowed: true,
    });
  });

  it("keeps keys independent and prunes expired windows", async () => {
    const now = 1_800_000_000_000;
    const first = `test:${crypto.randomUUID()}`;
    const second = `test:${crypto.randomUUID()}`;

    await consumeRateLimit(env.DB, first, 1, 60_000, now);
    expect(await consumeRateLimit(env.DB, second, 1, 60_000, now)).toEqual({
      allowed: true,
    });
    expect(await consumeRateLimit(env.DB, first, 1, 60_000, now)).toMatchObject({
      allowed: false,
    });

    const oldKey = `old:${crypto.randomUUID()}`;
    await env.DB.prepare(
      "INSERT INTO rate_limit_counters (key, window_start, count) VALUES (?, ?, 1)",
    )
      .bind(oldKey, now - 2 * 60 * 60_000)
      .run();
    await consumeRateLimit(env.DB, `${first}:new`, 1, 60_000, now);

    expect(
      await env.DB.prepare("SELECT count FROM rate_limit_counters WHERE key = ?")
        .bind(oldKey)
        .first(),
    ).toBeNull();
  });
});
