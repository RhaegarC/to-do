import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createApp } from "../../worker/app";
import type { EntraClaims } from "../../worker/auth/types";
import { ensureUser } from "../../worker/auth/users";
import { sortKeyBetween } from "../../shared/lists";

type ErrorBody = {
  error: {
    code: string;
    message: string;
    details: unknown;
    requestId: string;
  };
};

type ListBody = {
  list: {
    id: string;
    name: string;
    sortKey: string;
    isDefault: boolean;
    role: "owner" | "editor" | "viewer";
    version: number;
    createdAt: string;
    updatedAt: string;
  };
};

type ListsBody = {
  lists: ListBody["list"][];
};

type MeBody = {
  settings: { defaultListId: string | null };
};

function identity(overrides: Partial<EntraClaims> = {}): EntraClaims {
  return {
    oid: crypto.randomUUID(),
    tid: crypto.randomUUID(),
    name: "List Host User",
    preferred_username: "lists@example.com",
    email: "lists@example.com",
    ...overrides,
  };
}

function appFor(claims: EntraClaims) {
  return createApp({ verifyToken: async () => claims });
}

async function request(
  claims: EntraClaims,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("Authorization", "Bearer test-token");
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  return appFor(claims).request(path, { ...init, headers }, env);
}

async function create(claims: EntraClaims, name: string, extra: Record<string, unknown> = {}) {
  const response = await request(claims, "/api/v1/lists", {
    method: "POST",
    body: JSON.stringify({ name, ...extra }),
  });
  const body = (await response.json()) as ListBody;

  return { response, body };
}

describe("lists API", () => {
  it("denies anonymous list access", async () => {
    const response = await createApp().request("/api/v1/lists", undefined, env);
    const body = (await response.json()) as ErrorBody;

    expect(response.status).toBe(401);
    expect(body.error.code).toBe("unauthorized");
  });

  it("creates a list with its owner membership and makes the first list default", async () => {
    const owner = identity();
    const { response, body } = await create(owner, "  Work  ");

    expect(response.status).toBe(201);
    expect(body.list).toMatchObject({
      name: "Work",
      isDefault: true,
      role: "owner",
      version: 1,
    });
    expect(body.list.sortKey).toBe("a0");

    const me = await request(owner, "/api/v1/me");
    const meBody = (await me.json()) as MeBody;
    expect(meBody.settings.defaultListId).toBe(body.list.id);

    const list = await request(owner, "/api/v1/lists");
    const lists = (await list.json()) as ListsBody;
    expect(lists.lists.map((item) => item.id)).toEqual([body.list.id]);

    const membership = await env.DB.prepare(
      "SELECT role FROM list_members WHERE list_id = ?",
    )
      .bind(body.list.id)
      .first<{ role: string }>();
    expect(membership?.role).toBe("owner");
  });

  it("lists only the caller's lists in fractional order", async () => {
    const owner = identity();
    const first = await create(owner, "First");
    const second = await create(owner, "Second");
    const other = identity();
    await create(other, "Other user's list");

    const response = await request(owner, "/api/v1/lists");
    const body = (await response.json()) as ListsBody;

    expect(response.status).toBe(200);
    expect(body.lists.map((item) => item.name)).toEqual(["First", "Second"]);
    expect(body.lists[0]?.id).toBe(first.body.list.id);
    expect(body.lists[1]?.id).toBe(second.body.list.id);
  });

  it("renames, reorders between neighbours, and rejects a stale version", async () => {
    const owner = identity();
    const first = await create(owner, "First");
    const second = await create(owner, "Second");
    const third = await create(owner, "Third");

    const reordered = await request(owner, `/api/v1/lists/${third.body.list.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        expectedVersion: third.body.list.version,
        name: "Third renamed",
        sortKey: sortKeyBetween(first.body.list.sortKey, second.body.list.sortKey),
      }),
    });
    const reorderedBody = (await reordered.json()) as ListBody;

    expect(reordered.status).toBe(200);
    expect(reorderedBody.list.name).toBe("Third renamed");
    expect(reorderedBody.list.version).toBe(2);

    const ordered = await request(owner, "/api/v1/lists");
    const orderedBody = (await ordered.json()) as ListsBody;
    expect(orderedBody.lists.map((item) => item.name)).toEqual([
      "First",
      "Third renamed",
      "Second",
    ]);

    const stale = await request(owner, `/api/v1/lists/${third.body.list.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        expectedVersion: third.body.list.version,
        name: "Stale",
      }),
    });
    const staleBody = (await stale.json()) as ErrorBody;

    expect(stale.status).toBe(409);
    expect(staleBody.error.code).toBe("conflict");
    expect(staleBody.error.details).toMatchObject({
      current: { name: "Third renamed", version: 2 },
    });
  });

  it("validates names and fractional keys at the boundary", async () => {
    const owner = identity();
    const created = await create(owner, "Valid");

    const emptyName = await request(owner, "/api/v1/lists", {
      method: "POST",
      body: JSON.stringify({ name: "   " }),
    });
    expect(emptyName.status).toBe(422);

    const longName = await request(owner, "/api/v1/lists", {
      method: "POST",
      body: JSON.stringify({ name: "a".repeat(201) }),
    });
    expect(longName.status).toBe(422);

    const badKey = await request(owner, `/api/v1/lists/${created.body.list.id}`, {
      method: "PATCH",
      body: JSON.stringify({ expectedVersion: 1, sortKey: "not a key" }),
    });
    const badKeyBody = (await badKey.json()) as ErrorBody;
    expect(badKey.status).toBe(422);
    expect(badKeyBody.error.code).toBe("validation_failed");

    const tooLongKey = await request(owner, `/api/v1/lists/${created.body.list.id}`, {
      method: "PATCH",
      body: JSON.stringify({ expectedVersion: 1, sortKey: "a".repeat(256) }),
    });
    expect(tooLongKey.status).toBe(422);

    const noVersion = await request(owner, `/api/v1/lists/${created.body.list.id}`, {
      method: "PATCH",
      body: JSON.stringify({ name: "No version" }),
    });
    expect(noVersion.status).toBe(422);
  });

  it("switches the default list and clears it when that list is deleted", async () => {
    const owner = identity();
    const first = await create(owner, "First");
    const second = await create(owner, "Second");

    const switched = await request(owner, `/api/v1/lists/${second.body.list.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        expectedVersion: second.body.list.version,
        isDefault: true,
      }),
    });
    const switchedBody = (await switched.json()) as ListBody;
    expect(switched.status).toBe(200);
    expect(switchedBody.list.isDefault).toBe(true);

    const afterSwitch = await request(owner, "/api/v1/lists");
    const afterSwitchBody = (await afterSwitch.json()) as ListsBody;
    expect(afterSwitchBody.lists.map((item) => item.isDefault)).toEqual([false, true]);

    const removed = await request(owner, `/api/v1/lists/${second.body.list.id}`, {
      method: "DELETE",
    });
    expect(removed.status).toBe(204);

    const me = await request(owner, "/api/v1/me");
    const meBody = (await me.json()) as MeBody;
    expect(meBody.settings.defaultListId).toBeNull();

    const remaining = await request(owner, "/api/v1/lists");
    const remainingBody = (await remaining.json()) as ListsBody;
    expect(remainingBody.lists.map((item) => item.id)).toEqual([first.body.list.id]);
  });

  it("returns 404 for non-members and 403 for non-owner members", async () => {
    const owner = identity();
    const created = await create(owner, "Shared");

    const memberClaims = identity({ email: "member@example.com" });
    const member = (await ensureUser(env.DB, memberClaims)).user;
    await env.DB.prepare(
      "INSERT INTO list_members (list_id, user_id, role) VALUES (?, ?, ?)",
    )
      .bind(created.body.list.id, member.id, "viewer")
      .run();

    const memberRead = await request(memberClaims, `/api/v1/lists/${created.body.list.id}`);
    expect(memberRead.status).toBe(200);

    const memberRename = await request(
      memberClaims,
      `/api/v1/lists/${created.body.list.id}`,
      {
        method: "PATCH",
        body: JSON.stringify({ expectedVersion: 1, name: "Hijacked" }),
      },
    );
    const memberBody = (await memberRename.json()) as ErrorBody;
    expect(memberRename.status).toBe(403);
    expect(memberBody.error.code).toBe("forbidden");

    const memberDelete = await request(
      memberClaims,
      `/api/v1/lists/${created.body.list.id}`,
      { method: "DELETE" },
    );
    expect(memberDelete.status).toBe(403);

    const outsider = identity({ email: "outsider@example.com" });
    const outsiderRead = await request(outsider, `/api/v1/lists/${created.body.list.id}`);
    expect(outsiderRead.status).toBe(404);

    const outsiderRename = await request(
      outsider,
      `/api/v1/lists/${created.body.list.id}`,
      {
        method: "PATCH",
        body: JSON.stringify({ expectedVersion: 1, name: "Missing" }),
      },
    );
    const outsiderBody = (await outsiderRename.json()) as ErrorBody;
    expect(outsiderRename.status).toBe(404);
    expect(outsiderBody.error.code).toBe("not_found");

    const outsiderDelete = await request(
      outsider,
      `/api/v1/lists/${created.body.list.id}`,
      { method: "DELETE" },
    );
    expect(outsiderDelete.status).toBe(404);
  });
});
