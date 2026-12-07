import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { ensureUser } from "../../worker/auth/users";
import type { EntraClaims } from "../../worker/auth/types";

function identity(overrides: Partial<EntraClaims> = {}): EntraClaims {
  return {
    oid: crypto.randomUUID(),
    tid: crypto.randomUUID(),
    name: "Test User",
    preferred_username: "test@example.com",
    email: "Test@Example.com",
    ...overrides,
  };
}

async function countUsers(tid: string, oid: string) {
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS total FROM users WHERE entra_tid = ? AND entra_oid = ?",
  )
    .bind(tid, oid)
    .first<{ total: number }>();

  return row?.total ?? 0;
}

describe("JIT user provisioning", () => {
  it("creates one user and default settings on first sign-in", async () => {
    const claims = identity();
    const result = await ensureUser(env.DB, claims);

    expect(result.user.email).toBe("test@example.com");
    expect(result.user.displayName).toBe("Test User");
    expect(result.settings).toEqual({
      timeZone: "UTC",
      theme: "system",
      firstDayOfWeek: 0,
      defaultListId: null,
    });
    expect(await countUsers(claims.tid, claims.oid)).toBe(1);
  });

  it("updates the existing row without duplicating it", async () => {
    const claims = identity();
    const first = await ensureUser(env.DB, claims);
    const second = await ensureUser(env.DB, { ...claims, name: "Updated User" });

    expect(second.user.id).toBe(first.user.id);
    expect(second.user.displayName).toBe("Updated User");
    expect(await countUsers(claims.tid, claims.oid)).toBe(1);

    const row = await env.DB.prepare(
      "SELECT last_seen_at FROM users WHERE id = ?",
    )
      .bind(first.user.id)
      .first<{ last_seen_at: string | null }>();
    expect(row?.last_seen_at).toBeTruthy();
  });

  it("treats a different tenant or object id as a separate account", async () => {
    const first = identity();
    const second = identity({ oid: first.oid });
    const third = identity({ tid: first.tid });

    const firstUser = await ensureUser(env.DB, first);
    const secondUser = await ensureUser(env.DB, second);
    const thirdUser = await ensureUser(env.DB, third);

    expect(secondUser.user.id).not.toBe(firstUser.user.id);
    expect(thirdUser.user.id).not.toBe(firstUser.user.id);
    expect(await countUsers(first.tid, first.oid)).toBe(1);
    expect(await countUsers(second.tid, second.oid)).toBe(1);
    expect(await countUsers(third.tid, third.oid)).toBe(1);
  });
});
