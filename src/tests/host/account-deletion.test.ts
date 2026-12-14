import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { EntraClaims } from "../../worker/auth/types";
import { ensureUser } from "../../worker/auth/users";
import { createApp } from "../../worker/app";
import { uploadAttachment } from "../../worker/attachments/service";
import { createList } from "../../worker/lists/service";
import { createTask } from "../../worker/tasks/service";

function claims(
  overrides: Partial<EntraClaims> = {},
  iat = Math.floor(Date.now() / 1000),
): EntraClaims {
  return {
    oid: crypto.randomUUID(),
    tid: crypto.randomUUID(),
    name: "Delete Host User",
    preferred_username: "delete-host@example.com",
    email: "delete-host@example.com",
    iat,
    ...overrides,
  };
}

function appFor(identity: EntraClaims) {
  return createApp({ verifyToken: async () => identity });
}

async function request(
  identity: EntraClaims,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("Authorization", "Bearer test-token");
  if (init.body) {
    headers.set("Content-Type", "application/json");
  }

  return appFor(identity).request(path, { ...init, headers }, env);
}

async function count(sql: string, ...params: string[]) {
  const row = await env.DB.prepare(sql)
    .bind(...params)
    .first<{ total: number }>();

  return row?.total ?? 0;
}

describe("account deletion API", () => {
  it("requires fresh authentication and lists owned shared-list blockers", async () => {
    const ownerClaims = claims({ email: "delete-blocked-host@example.com" });
    const owner = (await ensureUser(env.DB, ownerClaims)).user;
    const member = (await ensureUser(env.DB, claims({ email: "delete-member@example.com" }))).user;
    const shared = await createList(env.DB, owner.id, { name: "Blocking shared" });
    expect(shared.ok).toBe(true);
    if (!shared.ok) {
      return;
    }

    await env.DB.prepare(
      "INSERT INTO list_members (list_id, user_id, role, joined_at) VALUES (?, ?, 'editor', ?)",
    )
      .bind(shared.list.id, member.id, new Date().toISOString())
      .run();

    const preflight = await request(ownerClaims, "/api/v1/me/deletion");
    expect(preflight.status).toBe(200);
    expect(await preflight.json()).toMatchObject({
      blocked: true,
      ownedSharedLists: [{ id: shared.list.id, name: "Blocking shared" }],
      disclosure: expect.stringContaining("30 days"),
    });

    const staleClaims = claims(
      { oid: ownerClaims.oid, tid: ownerClaims.tid, email: ownerClaims.email },
      Math.floor(Date.now() / 1000) - 400,
    );
    const stale = await request(staleClaims, "/api/v1/me", {
      method: "DELETE",
      body: JSON.stringify({ confirmation: "DELETE" }),
    });
    expect(stale.status).toBe(403);

    const wrongConfirmation = await request(ownerClaims, "/api/v1/me", {
      method: "DELETE",
      body: JSON.stringify({ confirmation: "delete" }),
    });
    expect(wrongConfirmation.status).toBe(422);

    const blocked = await request(ownerClaims, "/api/v1/me", {
      method: "DELETE",
      body: JSON.stringify({ confirmation: "DELETE" }),
    });
    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toMatchObject({
      error: {
        code: "conflict",
        details: { ownedSharedLists: [{ id: shared.list.id }] },
      },
    });
    expect(await count("SELECT COUNT(*) AS total FROM users WHERE id = ?", owner.id)).toBe(1);
  });

  it("deletes only the authenticated account and its personal R2 objects", async () => {
    const ownerClaims = claims({ email: "delete-ok-host@example.com" });
    const owner = (await ensureUser(env.DB, ownerClaims)).user;
    const survivorClaims = claims({ email: "delete-survivor@example.com" });
    const survivor = (await ensureUser(env.DB, survivorClaims)).user;
    const list = await createList(env.DB, owner.id, { name: "Delete me" });
    expect(list.ok).toBe(true);
    if (!list.ok) {
      return;
    }

    const task = await createTask(env.DB, owner.id, list.list.id, { title: "Delete task" });
    expect(task.ok).toBe(true);
    if (!task.ok) {
      return;
    }

    const uploaded = await uploadAttachment(
      env.DB,
      env.BUCKET,
      owner.id,
      task.task.id,
      new File(["delete"], "delete.txt", { type: "text/plain" }),
    );
    expect(uploaded.ok).toBe(true);
    if (!uploaded.ok) {
      return;
    }

    const key = await env.DB.prepare("SELECT r2_key FROM attachments WHERE id = ?")
      .bind(uploaded.attachment.id)
      .first<{ r2_key: string }>();
    expect(await env.BUCKET.get(key!.r2_key)).not.toBeNull();

    const anonymous = await appFor(ownerClaims).request(
      "/api/v1/me",
      {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation: "DELETE" }),
      },
      env,
    );
    expect(anonymous.status).toBe(401);

    const deleted = await request(ownerClaims, "/api/v1/me", {
      method: "DELETE",
      body: JSON.stringify({ confirmation: "DELETE" }),
    });
    expect(deleted.status).toBe(204);

    expect(await count("SELECT COUNT(*) AS total FROM users WHERE id = ?", owner.id)).toBe(0);
    expect(await count("SELECT COUNT(*) AS total FROM users WHERE id = ?", survivor.id)).toBe(1);
    expect(await count("SELECT COUNT(*) AS total FROM lists WHERE id = ?", list.list.id)).toBe(0);
    expect(await env.BUCKET.get(key!.r2_key)).toBeNull();
  });
});
