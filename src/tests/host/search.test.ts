import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { EntraClaims } from "../../worker/auth/types";
import { createApp } from "../../worker/app";

type Task = { id: string; title: string };
type SearchResult = {
  id: string;
  title: string;
  snippet: string;
  listName: string;
  listRole: string;
  completedAt: string | null;
};
type SearchBody = { results: SearchResult[]; nextCursor: string | null };

function identity(overrides: Partial<EntraClaims> = {}): EntraClaims {
  return {
    oid: crypto.randomUUID(),
    tid: crypto.randomUUID(),
    name: "Search Host User",
    preferred_username: "search-host@example.com",
    email: "search-host@example.com",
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

async function createList(claims: EntraClaims, name: string) {
  const response = await request(claims, "/api/v1/lists", {
    method: "POST",
    body: JSON.stringify({ name }),
  });
  const body = (await response.json()) as { list: { id: string } };
  expect(response.status).toBe(201);

  return body.list;
}

async function createTask(
  claims: EntraClaims,
  listId: string,
  body: Record<string, unknown>,
): Promise<Task> {
  const response = await request(claims, `/api/v1/lists/${listId}/tasks`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  const parsed = (await response.json()) as { task: Task };
  expect(response.status).toBe(201);

  return parsed.task;
}

async function search(claims: EntraClaims, query: string): Promise<SearchBody> {
  const response = await request(claims, `/api/v1/search?${query}`);
  expect(response.status).toBe(200);

  return (await response.json()) as SearchBody;
}

describe("search API", () => {
  it("denies anonymous access and validates boundaries", async () => {
    const anonymous = await createApp().request("/api/v1/search?q=task", undefined, env);
    expect(anonymous.status).toBe(401);

    const owner = identity();
    expect((await request(owner, "/api/v1/search?q=a")).status).toBe(422);
    expect((await request(owner, `/api/v1/search?q=${"a".repeat(101)}`)).status).toBe(422);
    expect((await request(owner, "/api/v1/search?q=ab&state=everything")).status).toBe(422);
    expect((await request(owner, "/api/v1/search?q=ab&limit=101")).status).toBe(422);
  });

  it("returns title/notes matches with list context and no cross-user leakage", async () => {
    const owner = identity();
    const other = identity({ email: "other@example.com" });
    const ownerList = await createList(owner, "Owner list");
    const otherList = await createList(other, "Other list");
    const title = await createTask(owner, ownerList.id, {
      title: "Quarterly ROADMAP",
      notes: "",
    });
    const notes = await createTask(owner, ownerList.id, {
      title: "Planning",
      notes: "Review the roadmap with the team",
    });
    await createTask(other, otherList.id, { title: "Other roadmap" });

    const result = await search(owner, "q=roadmap");
    expect(result.results.map((item) => item.id).sort()).toEqual([title.id, notes.id].sort());
    expect(result.results.every((item) => item.listName === "Owner list")).toBe(true);
    expect(result.results.every((item) => item.snippet.toLowerCase().includes("roadmap"))).toBe(
      true,
    );

    const otherResult = await search(other, "q=roadmap");
    expect(otherResult.results.map((item) => item.id)).not.toContain(title.id);
  });

  it("filters state and paginates with a stable cursor", async () => {
    const owner = identity();
    const list = await createList(owner, "Paging");
    const first = await createTask(owner, list.id, { title: "Search first" });
    const second = await createTask(owner, list.id, { title: "Search second" });
    const third = await createTask(owner, list.id, { title: "Search third" });
    await env.DB.prepare("UPDATE tasks SET updated_at = ? WHERE id = ?")
      .bind("2026-12-08T10:00:00.000Z", first.id)
      .run();
    await env.DB.prepare("UPDATE tasks SET updated_at = ? WHERE id = ?")
      .bind("2026-12-08T11:00:00.000Z", second.id)
      .run();
    await env.DB.prepare("UPDATE tasks SET updated_at = ? WHERE id = ?")
      .bind("2026-12-08T12:00:00.000Z", third.id)
      .run();

    const pageOne = await search(owner, "q=search&limit=2");
    expect(pageOne.results.map((item) => item.id)).toEqual([third.id, second.id]);
    expect(pageOne.nextCursor).toBeTruthy();

    const pageTwo = await search(
      owner,
      `q=search&limit=2&cursor=${encodeURIComponent(pageOne.nextCursor ?? "")}`,
    );
    expect(pageTwo.results.map((item) => item.id)).toEqual([first.id]);
    expect(pageTwo.nextCursor).toBeNull();

    await env.DB.prepare(
      "UPDATE tasks SET completed_at = '2026-12-08T13:00:00.000Z' WHERE id = ?",
    )
      .bind(third.id)
      .run();

    const open = await search(owner, "q=search&state=open");
    expect(open.results.map((item) => item.id)).not.toContain(third.id);

    const completed = await search(owner, "q=search&state=completed");
    expect(completed.results.map((item) => item.id)).toEqual([third.id]);
  });
});
