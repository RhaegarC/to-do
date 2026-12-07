import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createApp } from "../../worker/app";
import type { EntraClaims } from "../../worker/auth/types";
import type { Env } from "../../worker/types";

type MeBody = {
  user: { id: string; email: string | null; displayName: string };
  settings: {
    timeZone: string;
    theme: string;
    firstDayOfWeek: number;
    defaultListId: string | null;
  };
  pendingInviteCount: number;
};

function claims(overrides: Partial<EntraClaims> = {}): EntraClaims {
  return {
    oid: crypto.randomUUID(),
    tid: crypto.randomUUID(),
    name: "Host User",
    preferred_username: "host@example.com",
    email: "host@example.com",
    ...overrides,
  };
}

function appFor(identity: EntraClaims) {
  return createApp({ verifyToken: async () => identity });
}

describe("authenticated API", () => {
  it("keeps health public but denies anonymous /me", async () => {
    const health = await SELF.fetch("https://example.com/health");
    expect(health.status).toBe(200);

    const me = await SELF.fetch("https://example.com/api/v1/me");
    const body = (await me.json()) as { error: { code: string; requestId: string } };

    expect(me.status).toBe(401);
    expect(body.error.code).toBe("unauthorized");
  });

  it("denies malformed bearer tokens without leaking details", async () => {
    const response = await SELF.fetch("https://example.com/api/v1/me", {
      headers: { Authorization: "Bearer not-a-token" },
    });
    const text = await response.text();

    expect(response.status).toBe(401);
    expect(text).not.toContain("not-a-token");
    expect(text).not.toContain("stack");
  });

  it("fails closed when Worker auth configuration is missing", async () => {
    const response = await createApp().request(
      "/api/v1/me",
      { headers: { Authorization: "Bearer token" } },
      {} as Env,
    );

    expect(response.status).toBe(401);
  });

  it("provisions one user and returns /me with default settings", async () => {
    const identity = claims();
    const app = appFor(identity);
    const first = await app.request(
      "/api/v1/me",
      { headers: { Authorization: "Bearer test" } },
      env,
    );
    const firstBody = (await first.json()) as MeBody;

    expect(first.status).toBe(200);
    expect(firstBody.pendingInviteCount).toBe(0);
    expect(firstBody.user.email).toBe("host@example.com");
    expect(firstBody.settings).toEqual({
      timeZone: "UTC",
      theme: "system",
      firstDayOfWeek: 0,
      defaultListId: null,
    });
    expect(JSON.stringify(firstBody)).not.toContain("Bearer test");

    const count = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM users WHERE entra_tid = ? AND entra_oid = ?",
    )
      .bind(identity.tid, identity.oid)
      .first<{ total: number }>();
    expect(count?.total).toBe(1);

    const second = await app.request(
      "/api/v1/me",
      { headers: { Authorization: "Bearer test" } },
      env,
    );
    const secondBody = (await second.json()) as MeBody;

    expect(secondBody.user.id).toBe(firstBody.user.id);

    const after = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM users WHERE entra_tid = ? AND entra_oid = ?",
    )
      .bind(identity.tid, identity.oid)
      .first<{ total: number }>();
    expect(after?.total).toBe(1);
  });

  it("creates separate accounts for separate identities", async () => {
    const firstIdentity = claims();
    const secondIdentity = claims();
    const first = (await (
      await appFor(firstIdentity).request(
        "/api/v1/me",
        { headers: { Authorization: "Bearer test" } },
        env,
      )
    ).json()) as MeBody;
    const second = (await (
      await appFor(secondIdentity).request(
        "/api/v1/me",
        { headers: { Authorization: "Bearer test" } },
        env,
      )
    ).json()) as MeBody;

    expect(first.user.id).not.toBe(second.user.id);
  });
});
