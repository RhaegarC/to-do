import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";

const timestamp = "2026-12-07T00:00:00.000Z";

function id(prefix: string) {
  return `${prefix}_${crypto.randomUUID()}`;
}

async function insertUser(displayName = "Test User") {
  const user = { id: id("user"), tid: id("tid"), oid: id("oid"), displayName };

  await env.DB.prepare(
    "INSERT INTO users (id, entra_tid, entra_oid, display_name) VALUES (?, ?, ?, ?)",
  )
    .bind(user.id, user.tid, user.oid, user.displayName)
    .run();

  return user;
}

async function insertList(ownerId: string) {
  const listId = id("list");

  await env.DB.prepare(
    "INSERT INTO lists (id, owner_user_id, name, sort_key) VALUES (?, ?, ?, ?)",
  )
    .bind(listId, ownerId, "Test list", "a")
    .run();

  return listId;
}

async function insertTask(
  listId: string,
  options: { createdBy?: string; occurrenceDueAt?: string; seriesId?: string } = {},
) {
  const taskId = id("task");

  await env.DB.prepare(
    "INSERT INTO tasks (id, list_id, title, sort_key, created_by, series_id, occurrence_due_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(
      taskId,
      listId,
      "Test task",
      "a",
      options.createdBy ?? null,
      options.seriesId ?? null,
      options.occurrenceDueAt ?? null,
    )
    .run();

  return taskId;
}

async function count(table: string, column: string, value: string) {
  const row = await env.DB.prepare(`SELECT COUNT(*) AS total FROM ${table} WHERE ${column} = ?`)
    .bind(value)
    .first<{ total: number }>();

  return row?.total ?? 0;
}

describe("canonical D1 schema in the real local engine", () => {
  it("applies migrations and fills database defaults", async () => {
    const user = await insertUser();

    const userRow = await env.DB.prepare(
      "SELECT created_at, updated_at FROM users WHERE id = ?",
    )
      .bind(user.id)
      .first<{ created_at: string; updated_at: string }>();
    expect(userRow?.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(userRow?.updated_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

    await env.DB.prepare("INSERT INTO user_settings (user_id) VALUES (?)").bind(user.id).run();
    const settings = await env.DB.prepare(
      "SELECT time_zone, theme, first_day_of_week FROM user_settings WHERE user_id = ?",
    )
      .bind(user.id)
      .first<{ time_zone: string; theme: string; first_day_of_week: number }>();
    expect(settings).toEqual({ time_zone: "UTC", theme: "system", first_day_of_week: 0 });

    const listId = await insertList(user.id);
    const list = await env.DB.prepare(
      "SELECT is_default, imported_from_shared, version, created_at FROM lists WHERE id = ?",
    )
      .bind(listId)
      .first<{
        is_default: number;
        imported_from_shared: number;
        version: number;
        created_at: string;
      }>();
    expect(list).toMatchObject({
      is_default: 0,
      imported_from_shared: 0,
      version: 1,
    });
    expect(list?.created_at).toMatch(/Z$/);

    const taskId = await insertTask(listId);
    const task = await env.DB.prepare(
      "SELECT importance, recurrence_import_status, version, created_at, updated_at FROM tasks WHERE id = ?",
    )
      .bind(taskId)
      .first<{
        importance: string;
        recurrence_import_status: string;
        version: number;
        created_at: string;
        updated_at: string;
      }>();
    expect(task).toMatchObject({
      importance: "normal",
      recurrence_import_status: "none",
      version: 1,
    });
    expect(task?.created_at).toMatch(/Z$/);

    const stepId = id("step");
    await env.DB.prepare(
      "INSERT INTO task_steps (id, task_id, title, sort_key) VALUES (?, ?, ?, ?)",
    )
      .bind(stepId, taskId, "First step", "a")
      .run();
    const step = await env.DB.prepare(
      "SELECT is_completed, version FROM task_steps WHERE id = ?",
    )
      .bind(stepId)
      .first<{ is_completed: number; version: number }>();
    expect(step).toEqual({ is_completed: 0, version: 1 });

    const jobId = id("job");
    await env.DB.prepare(
      "INSERT INTO import_jobs (id, user_id, status, phase) VALUES (?, ?, ?, ?)",
    )
      .bind(jobId, user.id, "running", "lists")
      .run();
    const job = await env.DB.prepare(
      "SELECT include_shared, counts, started_at, updated_at FROM import_jobs WHERE id = ?",
    )
      .bind(jobId)
      .first<{
        include_shared: number;
        counts: string;
        started_at: string;
        updated_at: string;
      }>();
    expect(job).toMatchObject({ include_shared: 0, counts: "{}" });
    expect(job?.started_at).toMatch(/Z$/);
  });

  it("enforces unique identities, one owner, and one series occurrence", async () => {
    const first = await insertUser();
    const duplicate = {
      id: id("user"),
      tid: first.tid,
      oid: first.oid,
    };

    await expect(
      env.DB.prepare(
        "INSERT INTO users (id, entra_tid, entra_oid, display_name) VALUES (?, ?, ?, ?)",
      )
        .bind(duplicate.id, duplicate.tid, duplicate.oid, "Duplicate")
        .run(),
    ).rejects.toThrow();

    const second = await insertUser();
    const listId = await insertList(first.id);
    await env.DB.prepare(
      "INSERT INTO list_members (list_id, user_id, role) VALUES (?, ?, ?)",
    )
      .bind(listId, first.id, "owner")
      .run();

    await expect(
      env.DB.prepare("INSERT INTO list_members (list_id, user_id, role) VALUES (?, ?, ?)")
        .bind(listId, second.id, "owner")
        .run(),
    ).rejects.toThrow();

    const seriesId = id("series");
    await insertTask(listId, { occurrenceDueAt: timestamp, seriesId });

    await expect(
      insertTask(listId, { occurrenceDueAt: timestamp, seriesId }),
    ).rejects.toThrow();
  });

  it("cascades task, list, and user deletes without orphans", async () => {
    const owner = await insertUser("Owner");
    const creator = await insertUser("Creator");
    const listId = await insertList(owner.id);
    await env.DB.prepare(
      "INSERT INTO list_members (list_id, user_id, role) VALUES (?, ?, ?)",
    )
      .bind(listId, owner.id, "owner")
      .run();

    const firstTask = await insertTask(listId, { createdBy: creator.id });
    const stepId = id("step");
    const linkId = id("link");
    const attachmentId = id("attachment");
    const inviteId = id("invite");

    await env.DB.prepare(
      "INSERT INTO task_steps (id, task_id, title, sort_key) VALUES (?, ?, ?, ?)",
    )
      .bind(stepId, firstTask, "Step", "a")
      .run();
    await env.DB.prepare(
      "INSERT INTO task_linked_resources (id, task_id, url) VALUES (?, ?, ?)",
    )
      .bind(linkId, firstTask, "https://example.com")
      .run();
    await env.DB.prepare(
      "INSERT INTO my_day (user_id, task_id, day) VALUES (?, ?, ?)",
    )
      .bind(creator.id, firstTask, "2026-12-07")
      .run();
    await env.DB.prepare(
      "INSERT INTO attachments (id, task_id, uploaded_by, r2_key, file_name, content_type, size_bytes) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
      .bind(attachmentId, firstTask, creator.id, id("r2"), "notes.txt", "text/plain", 5)
      .run();
    await env.DB.prepare(
      "INSERT INTO list_invites (id, list_id, invited_email, role, token_hash, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
      .bind(inviteId, listId, "invitee@example.com", "editor", id("hash"), timestamp)
      .run();

    await env.DB.prepare("DELETE FROM tasks WHERE id = ?").bind(firstTask).run();

    expect(await count("task_steps", "task_id", firstTask)).toBe(0);
    expect(await count("task_linked_resources", "task_id", firstTask)).toBe(0);
    expect(await count("my_day", "task_id", firstTask)).toBe(0);
    expect(await count("attachments", "task_id", firstTask)).toBe(0);

    const secondTask = await insertTask(listId, { createdBy: creator.id });
    const listAttachmentId = id("attachment");
    await env.DB.prepare(
      "INSERT INTO attachments (id, task_id, uploaded_by, r2_key, file_name, content_type, size_bytes) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
      .bind(listAttachmentId, secondTask, creator.id, id("r2"), "list.txt", "text/plain", 4)
      .run();

    await env.DB.prepare("DELETE FROM lists WHERE id = ?").bind(listId).run();

    expect(await count("lists", "id", listId)).toBe(0);
    expect(await count("tasks", "list_id", listId)).toBe(0);
    expect(await count("task_steps", "id", stepId)).toBe(0);
    expect(await count("task_linked_resources", "id", linkId)).toBe(0);
    expect(await count("attachments", "id", listAttachmentId)).toBe(0);
    expect(await count("list_invites", "id", inviteId)).toBe(0);
    expect(await count("list_members", "list_id", listId)).toBe(0);

    const survivorList = await insertList(owner.id);
    const survivorTask = await insertTask(survivorList, { createdBy: creator.id });

    await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(creator.id).run();
    const survivor = await env.DB.prepare("SELECT created_by FROM tasks WHERE id = ?")
      .bind(survivorTask)
      .first<{ created_by: string | null }>();
    expect(survivor?.created_by).toBeNull();

    await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(owner.id).run();
    expect(await count("lists", "id", survivorList)).toBe(0);
    expect(await count("tasks", "id", survivorTask)).toBe(0);
  });

  it("round-trips a row in a fresh scope", async () => {
    const user = await insertUser("Round Trip");
    const row = await env.DB.prepare(
      "SELECT entra_tid, entra_oid, display_name, email FROM users WHERE id = ?",
    )
      .bind(user.id)
      .first<{
        entra_tid: string;
        entra_oid: string;
        display_name: string;
        email: string | null;
      }>();

    expect(row).toEqual({
      entra_tid: user.tid,
      entra_oid: user.oid,
      display_name: "Round Trip",
      email: null,
    });
  });
});
