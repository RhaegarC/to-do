import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { EntraClaims } from "../../worker/auth/types";
import { ensureUser } from "../../worker/auth/users";
import { createApp } from "../../worker/app";

type Member = {
  userId: string;
  displayName: string;
  email: string | null;
  role: "owner" | "editor" | "viewer";
  joinedAt: string;
};
type MembersBody = { members: Member[] };
type MemberBody = { member: Member };
type List = { id: string; name: string };
type Task = { id: string };

function identity(overrides: Partial<EntraClaims> = {}): EntraClaims {
  return {
    oid: crypto.randomUUID(),
    tid: crypto.randomUUID(),
    name: "Member Host User",
    preferred_username: "member-host@example.com",
    email: "member-host@example.com",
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

async function createList(claims: EntraClaims, name = "Shared list"): Promise<List> {
  const response = await request(claims, "/api/v1/lists", {
    method: "POST",
    body: JSON.stringify({ name }),
  });
  const body = (await response.json()) as { list: List };
  expect(response.status).toBe(201);

  return body.list;
}

async function createTask(claims: EntraClaims, listId: string): Promise<Task> {
  const response = await request(claims, `/api/v1/lists/${listId}/tasks`, {
    method: "POST",
    body: JSON.stringify({ title: "Shared task" }),
  });
  const body = (await response.json()) as { task: Task };
  expect(response.status).toBe(201);

  return body.task;
}

async function addMember(listId: string, userId: string, role: string) {
  await env.DB.prepare(
    "INSERT INTO list_members (list_id, user_id, role) VALUES (?, ?, ?)",
  )
    .bind(listId, userId, role)
    .run();
}

async function members(claims: EntraClaims, listId: string) {
  const response = await request(claims, `/api/v1/lists/${listId}/members`);
  expect(response.status).toBe(200);

  return (await response.json()) as MembersBody;
}

describe("member API", () => {
  it("denies anonymous and non-member access to the member list", async () => {
    const anonymous = await createApp().request(
      "/api/v1/lists/00000000-0000-0000-0000-000000000000/members",
      undefined,
      env,
    );
    expect(anonymous.status).toBe(401);

    const owner = identity();
    const outsider = identity({ email: "outsider@example.com" });
    const list = await createList(owner);
    expect((await request(outsider, `/api/v1/lists/${list.id}/members`)).status).toBe(404);
    expect(
      (
        await request(outsider, `/api/v1/lists/${list.id}/members/missing-user`, {
          method: "PATCH",
          body: JSON.stringify({ role: "viewer" }),
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await request(outsider, `/api/v1/lists/${list.id}/members/missing-user`, {
          method: "DELETE",
        })
      ).status,
    ).toBe(404);
    expect(
      (await request(outsider, `/api/v1/lists/${list.id}/leave`, { method: "POST" }))
        .status,
    ).toBe(404);
    expect(
      (
        await request(outsider, `/api/v1/lists/${list.id}/transfer`, {
          method: "POST",
          body: JSON.stringify({ userId: "missing-user" }),
        })
      ).status,
    ).toBe(404);
  });

  it("shows role badges to members and enforces owner-only role changes", async () => {
    const owner = identity();
    const editorClaims = identity({ email: "editor@example.com" });
    const viewerClaims = identity({ email: "viewer@example.com" });
    const editor = (await ensureUser(env.DB, editorClaims)).user;
    const viewer = (await ensureUser(env.DB, viewerClaims)).user;
    const list = await createList(owner);
    await addMember(list.id, editor.id, "editor");
    await addMember(list.id, viewer.id, "viewer");

    const listMembers = await members(viewerClaims, list.id);
    expect(listMembers.members).toHaveLength(3);
    expect(listMembers.members[0]?.role).toBe("owner");

    const changed = await request(
      owner,
      `/api/v1/lists/${list.id}/members/${viewer.id}`,
      {
        method: "PATCH",
        body: JSON.stringify({ role: "editor" }),
      },
    );
    const changedBody = (await changed.json()) as MemberBody;
    expect(changed.status).toBe(200);
    expect(changedBody.member.role).toBe("editor");

    const editorAttempt = await request(
      editorClaims,
      `/api/v1/lists/${list.id}/members/${viewer.id}`,
      {
        method: "PATCH",
        body: JSON.stringify({ role: "viewer" }),
      },
    );
    expect(editorAttempt.status).toBe(403);

    const ownerChange = await request(
      owner,
      `/api/v1/lists/${list.id}/members/${owner.oid}`,
      {
        method: "PATCH",
        body: JSON.stringify({ role: "editor" }),
      },
    );
    expect(ownerChange.status).toBe(404);

    const ownerRow = await env.DB.prepare(
      "SELECT user_id FROM list_members WHERE list_id = ? AND role = 'owner'",
    )
      .bind(list.id)
      .first<{ user_id: string }>();

    const changeOwnerRole = await request(
      owner,
      `/api/v1/lists/${list.id}/members/${ownerRow?.user_id}`,
      {
        method: "PATCH",
        body: JSON.stringify({ role: "editor" }),
      },
    );
    expect(changeOwnerRole.status).toBe(422);
  });

  it("removes a member immediately without deleting the list or tasks", async () => {
    const owner = identity();
    const editorClaims = identity({ email: "editor@example.com" });
    const editor = (await ensureUser(env.DB, editorClaims)).user;
    const list = await createList(owner);
    const task = await createTask(owner, list.id);
    await addMember(list.id, editor.id, "editor");

    const ownerRow = await env.DB.prepare(
      "SELECT user_id FROM list_members WHERE list_id = ? AND role = 'owner'",
    )
      .bind(list.id)
      .first<{ user_id: string }>();

    const editorRemove = await request(
      editorClaims,
      `/api/v1/lists/${list.id}/members/${ownerRow?.user_id}`,
      { method: "DELETE" },
    );
    expect(editorRemove.status).toBe(403);

    const removed = await request(
      owner,
      `/api/v1/lists/${list.id}/members/${editor.id}`,
      { method: "DELETE" },
    );
    expect(removed.status).toBe(204);

    expect((await request(editorClaims, `/api/v1/tasks/${task.id}`)).status).toBe(404);
    expect((await request(editorClaims, `/api/v1/lists/${list.id}`)).status).toBe(404);

    const ownerTasks = await request(owner, `/api/v1/lists/${list.id}/tasks`);
    expect(ownerTasks.status).toBe(200);
    const ownerTasksBody = (await ownerTasks.json()) as { tasks: Task[] };
    expect(ownerTasksBody.tasks.map((item) => item.id)).toEqual([task.id]);

    const removedEditorRemove = await request(
      editorClaims,
      `/api/v1/lists/${list.id}/members/${editor.id}`,
      { method: "DELETE" },
    );
    expect(removedEditorRemove.status).toBe(404);
  });

  it("lets non-owners leave and blocks owner leave", async () => {
    const owner = identity();
    const viewerClaims = identity({ email: "viewer@example.com" });
    const viewer = (await ensureUser(env.DB, viewerClaims)).user;
    const list = await createList(owner);
    await addMember(list.id, viewer.id, "viewer");

    const ownerLeave = await request(owner, `/api/v1/lists/${list.id}/leave`, {
      method: "POST",
    });
    expect(ownerLeave.status).toBe(422);

    const viewerLeave = await request(
      viewerClaims,
      `/api/v1/lists/${list.id}/leave`,
      { method: "POST" },
    );
    expect(viewerLeave.status).toBe(204);
    expect((await request(viewerClaims, `/api/v1/lists/${list.id}`)).status).toBe(404);

    const ownerList = await request(owner, `/api/v1/lists/${list.id}`);
    expect(ownerList.status).toBe(200);
  });

  it("transfers ownership atomically and enforces owner-only transfer", async () => {
    const owner = identity();
    const editorClaims = identity({ email: "editor@example.com" });
    const outsiderClaims = identity({ email: "outsider@example.com" });
    const editor = (await ensureUser(env.DB, editorClaims)).user;
    await ensureUser(env.DB, outsiderClaims);
    const list = await createList(owner);
    await addMember(list.id, editor.id, "editor");

    const editorTransfer = await request(
      editorClaims,
      `/api/v1/lists/${list.id}/transfer`,
      {
        method: "POST",
        body: JSON.stringify({ userId: editor.id }),
      },
    );
    expect(editorTransfer.status).toBe(403);

    const transferred = await request(owner, `/api/v1/lists/${list.id}/transfer`, {
      method: "POST",
      body: JSON.stringify({ userId: editor.id }),
    });
    expect(transferred.status).toBe(200);
    const transferredBody = (await transferred.json()) as MembersBody;
    const roles = new Map(
      transferredBody.members.map((member) => [member.userId, member.role]),
    );
    expect(roles.get(editor.id)).toBe("owner");

    const ownerRow = await env.DB.prepare(
      "SELECT user_id FROM list_members WHERE list_id = ? AND role = 'owner'",
    )
      .bind(list.id)
      .first<{ user_id: string }>();
    expect(ownerRow?.user_id).toBe(editor.id);

    const oldOwnerMember = transferredBody.members.find(
      (member) => member.userId !== editor.id && member.role === "editor",
    );
    expect(oldOwnerMember).toBeTruthy();

    const outsiderTransfer = await request(
      editorClaims,
      `/api/v1/lists/${list.id}/transfer`,
      {
        method: "POST",
        body: JSON.stringify({ userId: "missing-user" }),
      },
    );
    expect(outsiderTransfer.status).toBe(404);
  });
});
