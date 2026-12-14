import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { EntraClaims } from "../../worker/auth/types";
import { createApp } from "../../worker/app";
import { ensureUser } from "../../worker/auth/users";
import { createList } from "../../worker/lists/service";
import { createTask } from "../../worker/tasks/service";

function claims(overrides: Partial<EntraClaims> = {}): EntraClaims {
  return {
    oid: crypto.randomUUID(),
    tid: crypto.randomUUID(),
    name: "Guardrail User",
    preferred_username: "guardrail@example.com",
    email: "guardrail@example.com",
    ...overrides,
  };
}

async function request(
  identity: EntraClaims,
  path: string,
  init: RequestInit = {},
  bindings: typeof env = env,
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("Authorization", "Bearer test-token");
  if (init.body) {
    headers.set("Content-Type", "application/json");
  }

  return createApp({ verifyToken: async () => identity }).request(
    path,
    { ...init, headers },
    bindings,
  );
}

describe("abuse guardrails", () => {
  it("returns a retryable 429 after the per-user general API limit", async () => {
    const identity = claims();
    await ensureUser(env.DB, identity);
    const app = createApp({ verifyToken: async () => identity });
    let last: Response | null = null;

    for (let index = 0; index < 120; index += 1) {
      last = await app.request(
        "/api/v1/me",
        { headers: { Authorization: "Bearer test-token" } },
        env,
      );
      expect(last.status).toBe(200);
    }

    const limited = await app.request(
      "/api/v1/me",
      { headers: { Authorization: "Bearer test-token" } },
      env,
    );
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThan(0);
  });

  it("pauses imports and uploads while reads continue", async () => {
    const identity = claims({ email: "kill-switch@example.com" });
    const owner = (await ensureUser(env.DB, identity)).user;
    const list = await createList(env.DB, owner.id, { name: "Readable" });
    expect(list.ok).toBe(true);
    if (!list.ok) {
      return;
    }

    const task = await createTask(env.DB, owner.id, list.list.id, { title: "Readable task" });
    expect(task.ok).toBe(true);
    if (!task.ok) {
      return;
    }

    const killed = { ...env, KILL_SWITCH: "true" } as typeof env;
    const me = await request(identity, "/api/v1/me", {}, killed);
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({ killSwitch: true });

    const reads = await request(identity, `/api/v1/lists/${list.list.id}/tasks`, {}, killed);
    expect(reads.status).toBe(200);

    const importStart = await request(
      identity,
      "/api/v1/imports",
      { method: "POST", body: JSON.stringify({ includeShared: false }) },
      killed,
    );
    expect(importStart.status).toBe(503);
    expect(importStart.headers.get("Retry-After")).toBe("300");
    expect(await importStart.json()).toMatchObject({
      error: { code: "service_unavailable" },
    });

    const upload = await request(
      identity,
      `/api/v1/tasks/${task.task.id}/attachments`,
      { method: "POST" },
      killed,
    );
    expect(upload.status).toBe(503);
    expect(upload.headers.get("Retry-After")).toBe("300");
  });
});
