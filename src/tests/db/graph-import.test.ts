import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { EntraClaims } from "../../worker/auth/types";
import { ensureUser } from "../../worker/auth/users";
import type { GraphClient, GraphResult } from "../../worker/imports/graph";
import {
  defaultImportProcessor,
  type ImportJobRecord,
} from "../../worker/imports/processor";
import { deleteList } from "../../worker/lists/service";
import { deleteTask } from "../../worker/tasks/service";
import {
  completedTask,
  longTitleTask,
  ownedList,
  recurringTask,
  sharedList,
  sharedTask,
} from "../fixtures/graph-content";

function claims(overrides: Partial<EntraClaims> = {}): EntraClaims {
  return {
    oid: crypto.randomUUID(),
    tid: crypto.randomUUID(),
    name: "Graph Import User",
    preferred_username: "graph-import@example.com",
    email: "graph-import@example.com",
    ...overrides,
  };
}

async function user() {
  return (await ensureUser(env.DB, claims())).user;
}

function jobFor(userId: string, includeShared = false): ImportJobRecord {
  const now = new Date().toISOString();

  return {
    id: crypto.randomUUID(),
    userId,
    status: "running",
    includeShared,
    phase: "lists",
    cursor: null,
    counts: {},
    summary: null,
    error: null,
    startedAt: now,
    updatedAt: now,
    completedAt: null,
  };
}

function page<T>(value: unknown[], next?: string): GraphResult<T> {
  return {
    status: "ok",
    data: (next ? { value, "@odata.nextLink": next } : { value }) as T,
  };
}

function graphWith(lists = [ownedList, sharedList]): GraphClient {
  return {
    async get<T>(_token: string, path: string): Promise<GraphResult<T>> {
      if (path.startsWith("/me/todo/lists?") || path.endsWith("/lists-page-2")) {
        if (path.endsWith("/lists-page-2")) {
          return page<T>([sharedList]);
        }

        return page<T>([lists[0]!], "/lists-page-2");
      }

      if (path.includes("/list-owned/tasks")) {
        return page<T>([recurringTask, completedTask, longTitleTask]);
      }

      if (path.includes("/list-shared/tasks")) {
        return page<T>([sharedTask]);
      }

      throw new Error(`unexpected Graph path: ${path}`);
    },
  };
}

async function runImport(
  userId: string,
  includeShared = false,
  graph = graphWith(),
) {
  const job = jobFor(userId, includeShared);
  let cursor: string | null = null;
  let counts = job.counts;

  for (let tick = 0; tick < 20; tick += 1) {
    const result = await defaultImportProcessor({
      db: env.DB,
      job: { ...job, cursor, counts },
      graph,
      graphToken: "token",
      cursor,
    });

    if (result.status !== "running") {
      return result;
    }

    cursor = result.cursor;
    counts = result.counts;
  }

  throw new Error("import did not finish within 20 ticks");
}

async function one<T>(sql: string, ...params: string[]): Promise<T | null> {
  return env.DB.prepare(sql).bind(...params).first<T>();
}

async function ownedTask(userId: string, graphId: string): Promise<{ id: string } | null> {
  return one<{ id: string }>(
    `SELECT t.id FROM tasks t
     JOIN lists l ON l.id = t.list_id
     WHERE l.owner_user_id = ? AND t.graph_task_id = ?`,
    userId,
    graphId,
  );
}

describe("Graph content import against real local D1", () => {
  it("imports owned lists, tasks, steps, links, and raw recurrence", async () => {
    const owner = await user();
    const result = await runImport(owner.id);

    expect(result).toMatchObject({
      status: "completed",
      counts: {
        lists: 1,
        tasks: 3,
        steps: 2,
        linkedResources: 1,
        recurrences: 1,
        truncated: 1,
        skipped: 1,
      },
    });
    if (result.status !== "completed") {
      throw new Error("import did not complete");
    }
    expect(result.summary).toMatchObject({
      sharedCopies: 0,
      skippedByReason: { shared_list: 1 },
      errors: [],
    });

    const list = await one<{ id: string; imported_from_shared: number; is_default: number }>(
      "SELECT id, imported_from_shared, is_default FROM lists WHERE owner_user_id = ? AND name = ?",
      owner.id,
      ownedList.displayName,
    );
    expect(list).toMatchObject({ imported_from_shared: 0, is_default: 1 });
    expect(
      await one<{ default_list_id: string }>(
        "SELECT default_list_id FROM user_settings WHERE user_id = ?",
        owner.id,
      ),
    ).toEqual({ default_list_id: list?.id });

    const task = await one<Record<string, unknown>>(
      `SELECT t.id, t.title, t.notes, t.due_at, t.due_time_zone, t.start_at,
              t.reminder_at, t.importance, t.completed_at, t.completed_by,
              t.recurrence_raw, t.recurrence_import_status, t.created_at, t.updated_at
       FROM tasks t JOIN lists l ON l.id = t.list_id
       WHERE l.owner_user_id = ? AND t.graph_task_id = ?`,
      owner.id,
      recurringTask.id,
    );
    expect(task).toMatchObject({
      title: "Water the plants",
      notes: "Every second day",
      due_at: "2026-12-11T14:00:00.000Z",
      due_time_zone: "America/New_York",
      start_at: "2026-12-11T13:00:00.000Z",
      reminder_at: "2026-12-11T13:45:00.000Z",
      importance: "high",
      completed_at: null,
      completed_by: null,
      recurrence_import_status: "unsupported",
      created_at: "2026-12-01T10:00:00.000Z",
      updated_at: "2026-12-05T11:30:00.000Z",
    });
    expect(JSON.parse(String(task?.recurrence_raw))).toEqual(recurringTask.recurrence);

    const steps = await env.DB.prepare(
      "SELECT title, is_completed, graph_checklist_item_id FROM task_steps WHERE task_id = ? ORDER BY sort_key",
    )
      .bind(task?.id)
      .all<{ title: string; is_completed: number; graph_checklist_item_id: string }>();
    expect(steps.results).toEqual([
      {
        title: "Fill the watering can",
        is_completed: 1,
        graph_checklist_item_id: "step-1",
      },
      {
        title: "Water the ferns",
        is_completed: 0,
        graph_checklist_item_id: "step-2",
      },
    ]);

    const link = await one<Record<string, unknown>>(
      "SELECT application_name, display_name, url, graph_linked_resource_id FROM task_linked_resources WHERE task_id = ?",
      String(task?.id),
    );
    expect(link).toEqual({
      application_name: "Notes",
      display_name: "Plant guide",
      url: "https://example.com/plants",
      graph_linked_resource_id: "link-1",
    });

    const completed = await one<{ completed_at: string; completed_by: string }>(
      `SELECT t.completed_at, t.completed_by FROM tasks t
       JOIN lists l ON l.id = t.list_id
       WHERE l.owner_user_id = ? AND t.graph_task_id = ?`,
      owner.id,
      completedTask.id,
    );
    expect(completed).toEqual({
      completed_at: "2026-12-09T12:00:00.000Z",
      completed_by: owner.id,
    });

    const long = await one<{ title: string }>(
      `SELECT t.title FROM tasks t JOIN lists l ON l.id = t.list_id
       WHERE l.owner_user_id = ? AND t.graph_task_id = ?`,
      owner.id,
      longTitleTask.id,
    );
    expect(long?.title).toHaveLength(1_000);
    expect(
      await one(
        "SELECT id FROM lists WHERE owner_user_id = ? AND name = ?",
        owner.id,
        sharedList.displayName,
      ),
    ).toBeNull();
  });

  it("imports shared lists only with opt-in and marks them as copies", async () => {
    const owner = await user();
    const result = await runImport(owner.id, true);

    expect(result).toMatchObject({
      status: "completed",
      counts: { lists: 2, tasks: 4 },
    });
    if (result.status !== "completed") {
      throw new Error("import did not complete");
    }
    expect(result.summary).toMatchObject({ sharedCopies: 1 });
    expect(result.summary.warnings).toContain(
      "Shared lists were imported as copies",
    );

    const shared = await one<{ imported_from_shared: number }>(
      "SELECT imported_from_shared FROM lists WHERE owner_user_id = ? AND name = ?",
      owner.id,
      sharedList.displayName,
    );
    expect(shared).toEqual({ imported_from_shared: 1 });
    expect(await ownedTask(owner.id, sharedTask.id)).not.toBeNull();
  });

  it("merges new items only and never duplicates a repeat import", async () => {
    const owner = await user();
    await runImport(owner.id);
    const second = await runImport(owner.id);

    expect(second).toMatchObject({
      status: "completed",
      counts: { lists: 0, tasks: 0, skipped: 4 },
    });
    if (second.status !== "completed") {
      throw new Error("repeat import did not complete");
    }
    expect(second.summary).toMatchObject({
      skippedByReason: { shared_list: 1, mapped_task: 3 },
    });
    expect(
      await one<{ total: number }>(
        "SELECT COUNT(*) AS total FROM lists WHERE owner_user_id = ?",
        owner.id,
      ),
    ).toEqual({ total: 1 });
    expect(
      await one<{ total: number }>(
        `SELECT COUNT(*) AS total FROM tasks t
         JOIN lists l ON l.id = t.list_id WHERE l.owner_user_id = ?`,
        owner.id,
      ),
    ).toEqual({ total: 3 });
  });

  it("does not resurrect a deleted imported task or list", async () => {
    const owner = await user();
    await runImport(owner.id);
    const task = await ownedTask(owner.id, recurringTask.id);

    expect(
      task?.id
        ? await deleteTask(env.DB, owner.id, task.id)
        : { ok: false },
    ).toEqual({ ok: true });
    expect(
      await one(
        "SELECT 1 FROM graph_tombstones WHERE user_id = ? AND entity_type = 'task' AND graph_id = ?",
        owner.id,
        recurringTask.id,
      ),
    ).not.toBeNull();
    expect(
      await one(
        "SELECT 1 FROM graph_import_map WHERE user_id = ? AND entity_type = 'task' AND graph_id = ?",
        owner.id,
        recurringTask.id,
      ),
    ).toBeNull();

    const second = await runImport(owner.id);
    expect(second).toMatchObject({ status: "completed", counts: { tasks: 0 } });
    expect(await ownedTask(owner.id, recurringTask.id)).toBeNull();

    const list = await one<{ id: string }>(
      "SELECT id FROM lists WHERE owner_user_id = ? AND name = ?",
      owner.id,
      ownedList.displayName,
    );

    expect(
      list?.id ? await deleteList(env.DB, owner.id, list.id) : { ok: false },
    ).toEqual({ ok: true });
    expect(
      await one(
        "SELECT 1 FROM graph_tombstones WHERE user_id = ? AND entity_type = 'list' AND graph_id = ?",
        owner.id,
        ownedList.id,
      ),
    ).not.toBeNull();

    const third = await runImport(owner.id);
    expect(third).toMatchObject({ status: "completed", counts: { lists: 0 } });
    expect(
      await one(
        "SELECT id FROM lists WHERE owner_user_id = ? AND name = ?",
        owner.id,
        ownedList.displayName,
      ),
    ).toBeNull();
  });

  it("retries the first list page after a throttle without completing early", async () => {
    const owner = await user();
    const base = graphWith();
    let calls = 0;
    const throttledOnce: GraphClient = {
      async get<T>(token: string, path: string): Promise<GraphResult<T>> {
        calls += 1;

        if (calls === 1) {
          return { status: "throttled", retryAfterSeconds: 5 };
        }

        return base.get<T>(token, path);
      },
    };
    const job = jobFor(owner.id);
    const first = await defaultImportProcessor({
      db: env.DB,
      job,
      graph: throttledOnce,
      graphToken: "token",
      cursor: null,
    });

    expect(first).toMatchObject({ status: "paused", retryAfterSeconds: 5 });
    if (first.status !== "paused") {
      throw new Error("expected a paused import");
    }

    const second = await defaultImportProcessor({
      db: env.DB,
      job: { ...job, cursor: first.cursor, counts: first.counts },
      graph: throttledOnce,
      graphToken: "token",
      cursor: first.cursor,
    });

    expect(second).toMatchObject({
      status: "completed",
      counts: { lists: 1, tasks: 3 },
    });
  });

  it("cascades import maps and tombstones when the user is deleted", async () => {
    const owner = await user();
    await runImport(owner.id);
    const task = await ownedTask(owner.id, completedTask.id);

    expect(task).not.toBeNull();
    if (task) {
      await deleteTask(env.DB, owner.id, task.id);
    }

    expect(
      await one<{ total: number }>(
        "SELECT COUNT(*) AS total FROM graph_import_map WHERE user_id = ?",
        owner.id,
      ),
    ).toEqual({ total: 6 });
    expect(
      await one<{ total: number }>(
        "SELECT COUNT(*) AS total FROM graph_tombstones WHERE user_id = ?",
        owner.id,
      ),
    ).toEqual({ total: 1 });

    await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(owner.id).run();

    expect(
      await one<{ total: number }>(
        "SELECT COUNT(*) AS total FROM graph_import_map WHERE user_id = ?",
        owner.id,
      ),
    ).toEqual({ total: 0 });
    expect(
      await one<{ total: number }>(
        "SELECT COUNT(*) AS total FROM graph_tombstones WHERE user_id = ?",
        owner.id,
      ),
    ).toEqual({ total: 0 });
  });

  it("records a bad item and continues the job", async () => {
    const owner = await user();
    const broken = { ...ownedList, id: undefined as unknown as string };
    const graph: GraphClient = {
      async get<T>(_token: string, path: string): Promise<GraphResult<T>> {
        if (path.startsWith("/me/todo/lists?")) {
          return page<T>([ownedList, broken]);
        }

        if (path.includes("/list-owned/tasks")) {
          return page<T>([completedTask]);
        }

        throw new Error(`unexpected Graph path: ${path}`);
      },
    };

    const result = await runImport(owner.id, false, graph);

    expect(result).toMatchObject({
      status: "completed",
      counts: { lists: 1, tasks: 1, failed: 1 },
    });
    if (result.status !== "completed") {
      throw new Error("bad-item import did not complete");
    }
    expect(result.summary).toMatchObject({
      errors: [
        {
          entity: "list",
          graphId: "unknown",
          message: "Graph list is missing its id",
        },
      ],
    });
    expect(result.summary.warnings).toContain("1 item(s) could not be imported");
  });
});
