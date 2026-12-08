import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { EntraClaims } from "../../worker/auth/types";
import { ensureUser } from "../../worker/auth/users";
import { createList } from "../../worker/lists/service";
import { createTask } from "../../worker/tasks/service";
import { searchTasks } from "../../worker/search/service";

function claims(overrides: Partial<EntraClaims> = {}): EntraClaims {
  return {
    oid: crypto.randomUUID(),
    tid: crypto.randomUUID(),
    name: "Search User",
    preferred_username: "search@example.com",
    email: "search@example.com",
    ...overrides,
  };
}

async function user(overrides: Partial<EntraClaims> = {}) {
  return (await ensureUser(env.DB, claims(overrides))).user;
}

async function listFor(ownerId: string, name: string) {
  const result = await createList(env.DB, ownerId, { name });

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("list_create_failed");
  }

  return result.list;
}

async function taskFor(
  ownerId: string,
  listId: string,
  title: string,
  notes = "",
) {
  const result = await createTask(env.DB, ownerId, listId, { title, notes });

  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error("task_create_failed");
  }

  return result.task;
}

async function setUpdatedAt(taskId: string, updatedAt: string, completedAt?: string) {
  await env.DB.prepare("UPDATE tasks SET updated_at = ?, completed_at = ? WHERE id = ?")
    .bind(updatedAt, completedAt ?? null, taskId)
    .run();
}

describe("search against real local D1", () => {
  it("matches title and notes case-insensitively without crossing users", async () => {
    const owner = await user();
    const other = await user({ email: "other@example.com" });
    const list = await listFor(owner.id, "Work");
    const otherList = await listFor(other.id, "Other");
    const titleMatch = await taskFor(owner.id, list.id, "Quarterly ROADMAP");
    const notesMatch = await taskFor(owner.id, list.id, "Planning", "Review the roadmap");
    const otherMatch = await taskFor(other.id, otherList.id, "Quarterly roadmap");

    const result = await searchTasks(env.DB, owner.id, {
      q: "roadmap",
      state: "all",
      limit: 50,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }

    expect(result.results.map((item) => item.id).sort()).toEqual(
      [titleMatch.id, notesMatch.id].sort(),
    );
    expect(result.results.map((item) => item.id)).not.toContain(otherMatch.id);
    for (const item of result.results) {
      expect(item.snippet.toLowerCase()).toContain("roadmap");
      expect(item.listName).toBe("Work");
      expect(item.listRole).toBe("owner");
    }
  });

  it("treats percent and underscore as literals", async () => {
    const owner = await user();
    const list = await listFor(owner.id, "Literal");
    const percent = await taskFor(owner.id, list.id, "100% done");
    await taskFor(owner.id, list.id, "100x done");
    const underscore = await taskFor(owner.id, list.id, "a_b");
    await taskFor(owner.id, list.id, "axb");

    const percentResult = await searchTasks(env.DB, owner.id, {
      q: "100%",
      state: "all",
      limit: 50,
    });
    expect(percentResult.ok && percentResult.results.map((item) => item.id)).toEqual([
      percent.id,
    ]);

    const underscoreResult = await searchTasks(env.DB, owner.id, {
      q: "a_b",
      state: "all",
      limit: 50,
    });
    expect(underscoreResult.ok && underscoreResult.results.map((item) => item.id)).toEqual([
      underscore.id,
    ]);
  });

  it("filters open/completed and orders open tasks first", async () => {
    const owner = await user();
    const list = await listFor(owner.id, "States");
    const openOld = await taskFor(owner.id, list.id, "Search open old");
    const openNew = await taskFor(owner.id, list.id, "Search open new");
    const completed = await taskFor(owner.id, list.id, "Search completed");
    await setUpdatedAt(openOld.id, "2026-12-08T10:00:00.000Z");
    await setUpdatedAt(openNew.id, "2026-12-08T12:00:00.000Z");
    await setUpdatedAt(
      completed.id,
      "2026-12-08T13:00:00.000Z",
      "2026-12-08T13:00:00.000Z",
    );

    const all = await searchTasks(env.DB, owner.id, {
      q: "search",
      state: "all",
      limit: 50,
    });
    expect(all.ok && all.results.map((item) => item.id)).toEqual([
      openNew.id,
      openOld.id,
      completed.id,
    ]);

    const open = await searchTasks(env.DB, owner.id, {
      q: "search",
      state: "open",
      limit: 50,
    });
    expect(open.ok && open.results.map((item) => item.id)).toEqual([
      openNew.id,
      openOld.id,
    ]);

    const done = await searchTasks(env.DB, owner.id, {
      q: "search",
      state: "completed",
      limit: 50,
    });
    expect(done.ok && done.results.map((item) => item.id)).toEqual([completed.id]);
  });

  it("paginates with a stable cursor", async () => {
    const owner = await user();
    const list = await listFor(owner.id, "Paging");
    const first = await taskFor(owner.id, list.id, "Paging one");
    const second = await taskFor(owner.id, list.id, "Paging two");
    const third = await taskFor(owner.id, list.id, "Paging three");
    await setUpdatedAt(first.id, "2026-12-08T10:00:00.000Z");
    await setUpdatedAt(second.id, "2026-12-08T11:00:00.000Z");
    await setUpdatedAt(third.id, "2026-12-08T12:00:00.000Z");

    const pageOne = await searchTasks(env.DB, owner.id, {
      q: "paging",
      state: "all",
      limit: 2,
    });
    expect(pageOne.ok).toBe(true);
    if (!pageOne.ok) {
      return;
    }

    expect(pageOne.results.map((item) => item.id)).toEqual([third.id, second.id]);
    expect(pageOne.nextCursor).toBeTruthy();

    const pageTwo = await searchTasks(env.DB, owner.id, {
      q: "paging",
      state: "all",
      limit: 2,
      cursor: pageOne.nextCursor,
    });
    expect(pageTwo.ok).toBe(true);
    if (pageTwo.ok) {
      expect(pageTwo.results.map((item) => item.id)).toEqual([first.id]);
      expect(pageTwo.nextCursor).toBeNull();
    }

    expect(
      await searchTasks(env.DB, owner.id, {
        q: "paging",
        state: "all",
        limit: 2,
        cursor: "not-a-cursor",
      }),
    ).toEqual({ ok: false, reason: "invalid_cursor" });
  });

  it("includes shared lists for members and excludes non-members", async () => {
    const owner = await user();
    const viewer = await user({ email: "viewer@example.com" });
    const outsider = await user({ email: "outsider@example.com" });
    const list = await listFor(owner.id, "Shared search");
    const task = await taskFor(owner.id, list.id, "Shared roadmap");
    await env.DB.prepare(
      "INSERT INTO list_members (list_id, user_id, role) VALUES (?, ?, 'viewer')",
    )
      .bind(list.id, viewer.id)
      .run();

    const viewerResult = await searchTasks(env.DB, viewer.id, {
      q: "roadmap",
      state: "all",
      limit: 50,
    });
    expect(viewerResult.ok && viewerResult.results.map((item) => item.id)).toEqual([task.id]);

    const outsiderResult = await searchTasks(env.DB, outsider.id, {
      q: "roadmap",
      state: "all",
      limit: 50,
    });
    expect(outsiderResult.ok && outsiderResult.results).toEqual([]);
  });
});
