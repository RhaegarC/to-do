import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { EntraClaims } from "../../worker/auth/types";
import { ensureUser } from "../../worker/auth/users";
import { createApp } from "../../worker/app";

type Invite = {
  id: string;
  email: string;
  status: string;
  expiresAt: string;
  createdAt: string;
};
type InviteBody = {
  invite: Invite;
  invitePath: string;
  inviteUrl: string;
  emailSent: boolean;
  emailError?: string;
};
type PreviewBody = {
  status: "pending" | "invalid";
  listName?: string;
  inviterName?: string;
};
type List = { id: string; name: string };

function identity(overrides: Partial<EntraClaims> = {}): EntraClaims {
  return {
    oid: crypto.randomUUID(),
    tid: crypto.randomUUID(),
    name: "Invite Host User",
    preferred_username: "invite-host@example.com",
    email: "invite-host@example.com",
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

async function createList(claims: EntraClaims, name = "Roadmap"): Promise<List> {
  const response = await request(claims, "/api/v1/lists", {
    method: "POST",
    body: JSON.stringify({ name }),
  });
  const body = (await response.json()) as { list: List };
  expect(response.status).toBe(201);

  return body.list;
}

async function createInvite(
  claims: EntraClaims,
  listId: string,
  email: string,
): Promise<InviteBody> {
  const response = await request(claims, `/api/v1/lists/${listId}/invites`, {
    method: "POST",
    body: JSON.stringify({ email }),
  });
  expect(response.status).toBe(201);

  return (await response.json()) as InviteBody;
}

function tokenFromPath(path: string): string {
  return path.split("/").pop() ?? "";
}

async function preview(token: string, ip = "203.0.113.10"): Promise<Response> {
  const app = createApp();

  return app.request(
    `/api/v1/invites/${encodeURIComponent(token)}/preview`,
    { headers: { "CF-Connecting-IP": ip } },
    env,
  );
}

describe("invitations API", () => {
  it("lets an owner create, list, revoke, and resend an invitation without a role", async () => {
    const owner = identity();
    const list = await createList(owner);
    const created = await createInvite(owner, list.id, "First-Invitee@Example.com");

    expect(created.invite).toMatchObject({
      email: "first-invitee@example.com",
      status: "pending",
    });
    expect(created.invitePath.startsWith("/invite/")).toBe(true);
    expect(created.emailSent).toBe(false);
    expect(created.emailError).toBe("not_configured");

    const listed = await request(owner, `/api/v1/lists/${list.id}/invites`);
    expect(listed.status).toBe(200);
    const listedBody = (await listed.json()) as { invites: Invite[] };
    expect(listedBody.invites.map((invite) => invite.id)).toEqual([created.invite.id]);

    const pending = await preview(tokenFromPath(created.invitePath));
    expect(pending.status).toBe(200);
    expect((await pending.json()) as PreviewBody).toMatchObject({
      status: "pending",
      listName: "Roadmap",
    });

    const revoked = await request(
      owner,
      `/api/v1/lists/${list.id}/invites/${created.invite.id}`,
      { method: "DELETE" },
    );
    expect(revoked.status).toBe(204);
    const invalid = await preview(tokenFromPath(created.invitePath));
    expect((await invalid.json()) as PreviewBody).toEqual({ status: "invalid" });

    const resent = await request(
      owner,
      `/api/v1/lists/${list.id}/invites/${created.invite.id}/resend`,
      { method: "POST" },
    );
    expect(resent.status).toBe(201);
    const resentBody = (await resent.json()) as InviteBody;
    expect(resentBody.invitePath).not.toBe(created.invitePath);
    expect((await (await preview(tokenFromPath(created.invitePath))).json()) as PreviewBody).toEqual(
      { status: "invalid" },
    );
  });

  it("accepts the matching account and offers switching for a mismatch", async () => {
    const owner = identity();
    const inviteeClaims = identity({ email: "accept-invitee@example.com" });
    const list = await createList(owner);
    const created = await createInvite(owner, list.id, "accept-invitee@example.com");
    const token = tokenFromPath(created.invitePath);

    const mismatch = await request(
      identity({ email: "other@example.com" }),
      `/api/v1/invites/${token}/accept`,
      { method: "POST" },
    );
    expect(mismatch.status).toBe(409);
    const mismatchBody = (await mismatch.json()) as {
      error: { code: string; details: { email: string } };
    };
    expect(mismatchBody.error.code).toBe("conflict");
    expect(mismatchBody.error.details.email).toBe("accept-invitee@example.com");

    const accepted = await request(inviteeClaims, `/api/v1/invites/${token}/accept`, {
      method: "POST",
    });
    expect(accepted.status).toBe(200);
    const acceptedBody = (await accepted.json()) as {
      list: List;
      role: string;
    };
    expect(acceptedBody).toMatchObject({ list: { id: list.id }, role: "editor" });

    const listRead = await request(inviteeClaims, `/api/v1/lists/${list.id}`);
    expect(listRead.status).toBe(200);

    const second = await request(inviteeClaims, `/api/v1/invites/${token}/accept`, {
      method: "POST",
    });
    expect(second.status).toBe(404);

    const me = await request(inviteeClaims, "/api/v1/me/invites");
    const meBody = (await me.json()) as { invites: unknown[] };
    expect(meBody.invites).toHaveLength(0);
  });

  it("accepts token possession when the account has no email claim", async () => {
    const owner = identity();
    const list = await createList(owner);
    const created = await createInvite(owner, list.id, "no-email-invitee@example.com");
    const token = tokenFromPath(created.invitePath);
    const noEmail = identity({ email: undefined, preferred_username: "no-email" });

    const accepted = await request(noEmail, `/api/v1/invites/${token}/accept`, {
      method: "POST",
    });
    expect(accepted.status).toBe(200);
  });

  it("surfaces pending invites only to the matching signed-in email", async () => {
    const owner = identity();
    const invitee = identity({ email: "accept-invitee@example.com" });
    const other = identity({ email: "other@example.com" });
    const list = await createList(owner);
    const created = await createInvite(owner, list.id, "accept-invitee@example.com");

    const mine = await request(invitee, "/api/v1/me/invites");
    const mineBody = (await mine.json()) as {
      invites: Array<{ id: string; listName: string }>;
    };
    expect(mineBody.invites).toEqual([
      expect.objectContaining({ id: created.invite.id, listName: "Roadmap" }),
    ]);

    const theirs = await request(other, "/api/v1/me/invites");
    expect(((await theirs.json()) as { invites: unknown[] }).invites).toEqual([]);
  });

  it("enforces owner-only invitation management and non-member privacy", async () => {
    const owner = identity();
    const editorClaims = identity({ email: "editor@example.com" });
    const outsider = identity({ email: "outsider@example.com" });
    const list = await createList(owner);
    const editor = (await ensureUser(env.DB, editorClaims)).user;
    await env.DB.prepare(
      "INSERT INTO list_members (list_id, user_id, role) VALUES (?, ?, 'editor')",
    )
      .bind(list.id, editor.id)
      .run();

    expect(
      (
        await request(editorClaims, `/api/v1/lists/${list.id}/invites`, {
          method: "POST",
          body: JSON.stringify({ email: "new@example.com" }),
        })
      ).status,
    ).toBe(403);
    expect((await request(editorClaims, `/api/v1/lists/${list.id}/invites`)).status).toBe(403);
    expect(
      (await request(outsider, `/api/v1/lists/${list.id}/invites`)).status,
    ).toBe(404);
    expect(
      (await request(outsider, `/api/v1/lists/${list.id}/invites`, {
        method: "POST",
        body: JSON.stringify({ email: "new@example.com" }),
      })).status,
    ).toBe(404);
  });

  it("returns 401 for protected invite routes and 429 with Retry-After at the limit", async () => {
    const anonymousCreate = await createApp().request(
      "/api/v1/lists/00000000-0000-0000-0000-000000000000/invites",
      { method: "POST", body: JSON.stringify({ email: "a@example.com" }) },
      env,
    );
    expect(anonymousCreate.status).toBe(401);

    const owner = identity();
    const list = await createList(owner);

    for (let index = 0; index < 20; index += 1) {
      await createInvite(owner, list.id, `limited${index}@example.com`);
    }

    const limited = await request(owner, `/api/v1/lists/${list.id}/invites`, {
      method: "POST",
      body: JSON.stringify({ email: "overflow@example.com" }),
    });
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBeTruthy();

    const ip = `198.51.100.${Math.floor(Math.random() * 200) + 1}`;
    let lastStatus = 0;

    for (let index = 0; index < 31; index += 1) {
      lastStatus = (await preview("unknown-token-1234567890", ip)).status;
    }

    expect(lastStatus).toBe(429);
  });
});
