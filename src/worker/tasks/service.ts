import { nextSortKey } from "../../shared/lists";
import { canMoveTask, completionFields, stepCapReached } from "../../shared/tasks";
import { buildSnapshotSource } from "../../shared/polling";
import {
  buildRecurrenceRule,
  nextOccurrence,
  type RecurrenceInput,
} from "../../shared/recurrence";
import { canEditTasks, isListRole, type ListRole } from "../../shared/roles";
import { getListForUser } from "../lists/service";
import {
  tombstoneImportedEntity,
  tombstoneImportedTask,
} from "../imports/tombstones";

export type TaskImportance = "low" | "normal" | "high";

export type StepRecord = {
  id: string;
  taskId: string;
  title: string;
  isCompleted: boolean;
  sortKey: string;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type TaskRecord = {
  id: string;
  listId: string;
  title: string;
  notes: string;
  dueAt: string | null;
  dueTimeZone: string | null;
  startAt: string | null;
  reminderAt: string | null;
  importance: TaskImportance;
  completedAt: string | null;
  completedBy: string | null;
  recurrenceRule: string | null;
  recurrenceTimeZone: string | null;
  seriesId: string | null;
  sortKey: string;
  version: number;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  steps: StepRecord[];
};

export type TaskAccessResult =
  | { ok: true; task: TaskRecord; role: ListRole }
  | { ok: false; reason: "not_found" };

export type TaskWriteResult =
  | { ok: true; task: TaskRecord }
  | { ok: false; reason: "not_found" | "forbidden" | "conflict" }
  | { ok: false; reason: "stale"; current: TaskRecord }
  | { ok: false; reason: "limit" | "recurring" | "same_list" | "invalid" };

export type StepWriteResult =
  | { ok: true; step: StepRecord }
  | { ok: false; reason: "not_found" | "forbidden" | "conflict" | "limit" }
  | { ok: false; reason: "stale"; current: StepRecord };

export type DeleteResult =
  | { ok: true }
  | { ok: false; reason: "not_found" | "forbidden" };

export type TaskListView = "open" | "completed" | "all";

export type CreateTaskInput = {
  id?: string;
  title: string;
  notes?: string;
  dueAt?: string | null;
  dueTimeZone?: string | null;
  startAt?: string | null;
  reminderAt?: string | null;
  importance?: TaskImportance;
  sortKey?: string;
  recurrence?: RecurrenceInput;
};

export type UpdateTaskInput = {
  expectedVersion: number;
  title?: string;
  notes?: string;
  dueAt?: string | null;
  dueTimeZone?: string | null;
  startAt?: string | null;
  reminderAt?: string | null;
  importance?: TaskImportance;
  recurrence?: RecurrenceInput | null;
};

export type CompleteTaskInput = {
  expectedVersion: number;
  completed: boolean;
};

export type ReorderTaskInput = {
  expectedVersion: number;
  sortKey: string;
};

export type MoveTaskInput = {
  expectedVersion: number;
  targetListId: string;
  sortKey?: string;
};

export type CreateStepInput = {
  id?: string;
  title: string;
  isCompleted?: boolean;
  sortKey?: string;
};

export type UpdateStepInput = {
  expectedVersion: number;
  title?: string;
  isCompleted?: boolean;
  sortKey?: string;
};

export type TaskRow = {
  id: string;
  list_id: string;
  title: string;
  notes: string;
  due_at: string | null;
  due_time_zone: string | null;
  start_at: string | null;
  reminder_at: string | null;
  importance: string;
  completed_at: string | null;
  completed_by: string | null;
  recurrence_rule: string | null;
  recurrence_time_zone: string | null;
  series_id: string | null;
  sort_key: string;
  version: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  role?: string;
};

export type StepRow = {
  id: string;
  task_id: string;
  title: string;
  is_completed: number;
  sort_key: string;
  version: number;
  created_at: string;
  updated_at: string;
  role?: string;
};

const TASK_COLUMNS = `
  t.id, t.list_id, t.title, t.notes, t.due_at, t.due_time_zone, t.start_at,
  t.reminder_at, t.importance, t.completed_at, t.completed_by,
  t.recurrence_rule, t.recurrence_time_zone, t.series_id, t.sort_key, t.version,
  t.created_by, t.created_at, t.updated_at
`;

function role(value: string): ListRole {
  if (isListRole(value)) {
    return value;
  }

  throw new Error("invalid_list_role");
}

function importance(value: string): TaskImportance {
  if (value === "low" || value === "normal" || value === "high") {
    return value;
  }

  throw new Error("invalid_task_importance");
}

export function toStepRecord(row: StepRow): StepRecord {
  return {
    id: row.id,
    taskId: row.task_id,
    title: row.title,
    isCompleted: row.is_completed === 1,
    sortKey: row.sort_key,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toTaskRecord(row: TaskRow, steps: StepRecord[]): TaskRecord {
  return {
    id: row.id,
    listId: row.list_id,
    title: row.title,
    notes: row.notes,
    dueAt: row.due_at,
    dueTimeZone: row.due_time_zone,
    startAt: row.start_at,
    reminderAt: row.reminder_at,
    importance: importance(row.importance),
    completedAt: row.completed_at,
    completedBy: row.completed_by,
    recurrenceRule: row.recurrence_rule,
    recurrenceTimeZone: row.recurrence_time_zone,
    seriesId: row.series_id,
    sortKey: row.sort_key,
    version: row.version,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    steps,
  };
}

async function stepsForTask(db: D1Database, taskId: string): Promise<StepRecord[]> {
  const rows = await db
    .prepare(
      `SELECT id, task_id, title, is_completed, sort_key, version, created_at, updated_at
       FROM task_steps
       WHERE task_id = ?
       ORDER BY sort_key ASC, created_at ASC, id ASC`,
    )
    .bind(taskId)
    .all<StepRow>();

  return rows.results.map(toStepRecord);
}

async function stepsForList(db: D1Database, listId: string): Promise<Map<string, StepRecord[]>> {
  const rows = await db
    .prepare(
      `SELECT s.id, s.task_id, s.title, s.is_completed, s.sort_key, s.version,
              s.created_at, s.updated_at
       FROM task_steps s
       JOIN tasks t ON t.id = s.task_id
       WHERE t.list_id = ?
       ORDER BY s.sort_key ASC, s.created_at ASC, s.id ASC`,
    )
    .bind(listId)
    .all<StepRow>();
  const grouped = new Map<string, StepRecord[]>();

  for (const row of rows.results) {
    const steps = grouped.get(row.task_id) ?? [];
    steps.push(toStepRecord(row));
    grouped.set(row.task_id, steps);
  }

  return grouped;
}

async function taskForMember(
  db: D1Database,
  taskId: string,
  userId: string,
): Promise<{ task: TaskRow; role: ListRole } | null> {
  const row = await db
    .prepare(
      `SELECT ${TASK_COLUMNS}, m.role
       FROM tasks t
       JOIN list_members m ON m.list_id = t.list_id
       WHERE t.id = ? AND m.user_id = ?`,
    )
    .bind(taskId, userId)
    .first<TaskRow>();

  return row?.role ? { task: row, role: role(row.role) } : null;
}

async function readTask(db: D1Database, taskId: string): Promise<TaskRecord | null> {
  const row = await db
    .prepare(`SELECT ${TASK_COLUMNS} FROM tasks t WHERE t.id = ?`)
    .bind(taskId)
    .first<TaskRow>();

  return row ? toTaskRecord(row, await stepsForTask(db, taskId)) : null;
}

async function stepForMember(
  db: D1Database,
  stepId: string,
  userId: string,
): Promise<{ step: StepRow; role: ListRole } | null> {
  const row = await db
    .prepare(
      `SELECT s.id, s.task_id, s.title, s.is_completed, s.sort_key, s.version,
              s.created_at, s.updated_at, m.role
       FROM task_steps s
       JOIN tasks t ON t.id = s.task_id
       JOIN list_members m ON m.list_id = t.list_id
       WHERE s.id = ? AND m.user_id = ?`,
    )
    .bind(stepId, userId)
    .first<StepRow>();

  return row?.role ? { step: row, role: role(row.role) } : null;
}

async function readStep(db: D1Database, stepId: string): Promise<StepRecord | null> {
  const row = await db
    .prepare(
      `SELECT id, task_id, title, is_completed, sort_key, version, created_at, updated_at
       FROM task_steps WHERE id = ?`,
    )
    .bind(stepId)
    .first<StepRow>();

  return row ? toStepRecord(row) : null;
}

function canWrite(roleValue: ListRole): boolean {
  return canEditTasks(roleValue);
}

async function staleTask(db: D1Database, taskId: string): Promise<TaskWriteResult> {
  const current = await readTask(db, taskId);

  return current
    ? { ok: false, reason: "stale", current }
    : { ok: false, reason: "not_found" };
}

async function staleStep(db: D1Database, stepId: string): Promise<StepWriteResult> {
  const current = await readStep(db, stepId);

  return current
    ? { ok: false, reason: "stale", current }
    : { ok: false, reason: "not_found" };
}

export async function taskSnapshotEtag(
  db: D1Database,
  listId: string,
  userId: string,
): Promise<string | null> {
  const row = await db
    .prepare(
      `SELECT l.updated_at,
         (SELECT COUNT(*) FROM tasks t WHERE t.list_id = l.id) AS task_count,
         (SELECT MAX(t.updated_at) FROM tasks t WHERE t.list_id = l.id) AS task_updated_at,
         (SELECT COUNT(*) FROM task_steps s JOIN tasks t ON t.id = s.task_id WHERE t.list_id = l.id) AS step_count,
         (SELECT MAX(s.updated_at) FROM task_steps s JOIN tasks t ON t.id = s.task_id WHERE t.list_id = l.id) AS step_updated_at,
         (SELECT COUNT(*) FROM my_day d JOIN tasks t ON t.id = d.task_id WHERE t.list_id = l.id AND d.user_id = ?) AS my_day_count,
         (SELECT MAX(d.created_at) FROM my_day d JOIN tasks t ON t.id = d.task_id WHERE t.list_id = l.id AND d.user_id = ?) AS my_day_updated_at,
         (SELECT COUNT(*) FROM attachments a JOIN tasks t ON t.id = a.task_id WHERE t.list_id = l.id) AS attachment_count,
         (SELECT MAX(a.created_at) FROM attachments a JOIN tasks t ON t.id = a.task_id WHERE t.list_id = l.id) AS attachment_updated_at
       FROM lists l WHERE l.id = ?`,
    )
    .bind(userId, userId, listId)
    .first<{
      updated_at: string;
      task_count: number;
      task_updated_at: string | null;
      step_count: number;
      step_updated_at: string | null;
      my_day_count: number;
      my_day_updated_at: string | null;
      attachment_count: number;
      attachment_updated_at: string | null;
    }>();

  if (!row) {
    return null;
  }

  const source = buildSnapshotSource({
    listUpdatedAt: row.updated_at,
    taskCount: row.task_count,
    taskUpdatedAt: row.task_updated_at,
    stepCount: row.step_count,
    stepUpdatedAt: row.step_updated_at,
    myDayCount: row.my_day_count,
    myDayUpdatedAt: row.my_day_updated_at,
    attachmentCount: row.attachment_count,
    attachmentUpdatedAt: row.attachment_updated_at,
  });
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(source));

  return `"${Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("")}"`;
}

export async function listTasks(
  db: D1Database,
  listId: string,
  userId: string,
  view: TaskListView,
): Promise<
  { ok: true; tasks: TaskRecord[]; role: ListRole } | { ok: false; reason: "not_found" }
> {
  const access = await getListForUser(db, listId, userId);

  if (!access.ok) {
    return access;
  }

  const filter =
    view === "open"
      ? "AND t.completed_at IS NULL"
      : view === "completed"
        ? "AND t.completed_at IS NOT NULL"
        : "";
  const rows = await db
    .prepare(
      `SELECT ${TASK_COLUMNS}
       FROM tasks t
       WHERE t.list_id = ? ${filter}
       ORDER BY t.sort_key ASC, t.created_at ASC, t.id ASC`,
    )
    .bind(listId)
    .all<TaskRow>();
  const steps = await stepsForList(db, listId);

  return {
    ok: true,
    role: access.list.role,
    tasks: rows.results.map((row) => toTaskRecord(row, steps.get(row.id) ?? [])),
  };
}

export async function getTaskForUser(
  db: D1Database,
  taskId: string,
  userId: string,
): Promise<TaskAccessResult> {
  const access = await taskForMember(db, taskId, userId);

  if (!access) {
    return { ok: false, reason: "not_found" };
  }

  return {
    ok: true,
    role: access.role,
    task: toTaskRecord(access.task, await stepsForTask(db, taskId)),
  };
}

export async function createTask(
  db: D1Database,
  userId: string,
  listId: string,
  input: CreateTaskInput,
): Promise<TaskWriteResult> {
  const access = await getListForUser(db, listId, userId);

  if (!access.ok) {
    return access;
  }

  if (!canWrite(access.list.role)) {
    return { ok: false, reason: "forbidden" };
  }

  if (input.recurrence && !input.dueAt) {
    return { ok: false, reason: "invalid" };
  }

  const taskId = input.id ?? crypto.randomUUID();
  const existing = await db
    .prepare("SELECT id FROM tasks WHERE id = ?")
    .bind(taskId)
    .first<{ id: string }>();

  if (existing) {
    return { ok: false, reason: "conflict" };
  }

  const last = await db
    .prepare("SELECT sort_key FROM tasks WHERE list_id = ? ORDER BY sort_key DESC LIMIT 1")
    .bind(listId)
    .first<{ sort_key: string }>();
  const sortKey = input.sortKey ?? nextSortKey(last?.sort_key ?? null);
  const now = new Date().toISOString();
  const recurrenceRule = input.recurrence ? buildRecurrenceRule(input.recurrence) : null;
  const recurrenceTimeZone = input.recurrence ? input.dueTimeZone ?? "UTC" : null;
  const seriesId = input.recurrence ? taskId : null;
  const occurrenceDueAt = input.recurrence ? input.dueAt ?? null : null;

  await db
    .prepare(
      `INSERT INTO tasks
         (id, list_id, title, notes, due_at, due_time_zone, start_at, reminder_at,
          importance, recurrence_rule, recurrence_time_zone, series_id, occurrence_due_at,
          sort_key, version, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
    )
    .bind(
      taskId,
      listId,
      input.title.trim(),
      input.notes ?? "",
      input.dueAt ?? null,
      input.dueTimeZone ?? null,
      input.startAt ?? null,
      input.reminderAt ?? null,
      input.importance ?? "normal",
      recurrenceRule,
      recurrenceTimeZone,
      seriesId,
      occurrenceDueAt,
      sortKey,
      userId,
      now,
      now,
    )
    .run();

  const created = await readTask(db, taskId);

  if (!created) {
    throw new Error("task_create_readback_failed");
  }

  return { ok: true, task: created };
}

export async function updateTask(
  db: D1Database,
  userId: string,
  taskId: string,
  input: UpdateTaskInput,
): Promise<TaskWriteResult> {
  const access = await taskForMember(db, taskId, userId);

  if (!access) {
    return { ok: false, reason: "not_found" };
  }

  if (!canWrite(access.role)) {
    return { ok: false, reason: "forbidden" };
  }

  if (access.task.version !== input.expectedVersion) {
    return { ok: false, reason: "stale", current: toTaskRecord(access.task, []) };
  }

  const now = new Date().toISOString();
  const assignments = ["version = version + 1", "updated_at = ?"];
  const values: (string | number | null)[] = [now];

  if (input.title !== undefined) {
    assignments.push("title = ?");
    values.push(input.title.trim());
  }

  if (input.notes !== undefined) {
    assignments.push("notes = ?");
    values.push(input.notes);
  }

  if (input.dueAt !== undefined) {
    assignments.push("due_at = ?");
    values.push(input.dueAt);
  }

  if (input.dueTimeZone !== undefined) {
    assignments.push("due_time_zone = ?");
    values.push(input.dueTimeZone);
  }

  if (input.startAt !== undefined) {
    assignments.push("start_at = ?");
    values.push(input.startAt);
  }

  if (input.reminderAt !== undefined) {
    assignments.push("reminder_at = ?");
    values.push(input.reminderAt);
  }

  if (input.importance !== undefined) {
    assignments.push("importance = ?");
    values.push(input.importance);
  }

  if (input.recurrence !== undefined) {
    if (input.recurrence === null) {
      assignments.push(
        "recurrence_rule = NULL",
        "recurrence_raw = NULL",
        "recurrence_time_zone = NULL",
        "series_id = NULL",
        "occurrence_due_at = NULL",
      );
    } else {
      const dueAt = input.dueAt !== undefined ? input.dueAt : access.task.due_at;

      if (!dueAt) {
        return { ok: false, reason: "invalid" };
      }

      assignments.push(
        "recurrence_rule = ?",
        "recurrence_raw = NULL",
        "recurrence_time_zone = ?",
        "series_id = ?",
        "occurrence_due_at = ?",
      );
      values.push(
        buildRecurrenceRule(input.recurrence),
        input.dueTimeZone !== undefined
          ? input.dueTimeZone
          : access.task.due_time_zone ?? "UTC",
        access.task.series_id ?? taskId,
        dueAt,
      );
    }
  } else if (input.dueAt !== undefined && access.task.series_id) {
    if (!input.dueAt) {
      return { ok: false, reason: "invalid" };
    }

    assignments.push("occurrence_due_at = ?");
    values.push(input.dueAt);
  }

  const result = await db
    .prepare(
      `UPDATE tasks SET ${assignments.join(", ")} WHERE id = ? AND version = ?`,
    )
    .bind(...values, taskId, input.expectedVersion)
    .run();

  if ((result.meta.changes ?? 0) === 0) {
    return staleTask(db, taskId);
  }

  const updated = await readTask(db, taskId);

  return updated ? { ok: true, task: updated } : { ok: false, reason: "not_found" };
}

export async function completeTask(
  db: D1Database,
  userId: string,
  taskId: string,
  input: CompleteTaskInput,
): Promise<TaskWriteResult> {
  const access = await taskForMember(db, taskId, userId);

  if (!access) {
    return { ok: false, reason: "not_found" };
  }

  if (!canWrite(access.role)) {
    return { ok: false, reason: "forbidden" };
  }

  if (access.task.version !== input.expectedVersion) {
    return { ok: false, reason: "stale", current: toTaskRecord(access.task, []) };
  }

  const now = new Date().toISOString();
  const fields = completionFields(input.completed, userId, now);
  const result = await db
    .prepare(
      `UPDATE tasks
       SET completed_at = ?, completed_by = ?, version = version + 1, updated_at = ?
       WHERE id = ? AND version = ?`,
    )
    .bind(fields.completedAt, fields.completedBy, now, taskId, input.expectedVersion)
    .run();

  if ((result.meta.changes ?? 0) === 0) {
    return staleTask(db, taskId);
  }

  const task = await readTask(db, taskId);

  if (task && input.completed) {
    await spawnSuccessor(db, task);
  }

  return task ? { ok: true, task } : { ok: false, reason: "not_found" };
}

async function spawnSuccessor(db: D1Database, task: TaskRecord): Promise<void> {
  if (!task.recurrenceRule || !task.seriesId || !task.dueAt) {
    return;
  }

  const count = await db
    .prepare("SELECT COUNT(*) AS total FROM tasks WHERE series_id = ?")
    .bind(task.seriesId)
    .first<{ total: number }>();
  const nextDue = nextOccurrence(
    task.dueAt,
    task.recurrenceTimeZone ?? "UTC",
    task.recurrenceRule,
    count?.total ?? 1,
  );

  if (!nextDue) {
    return;
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const last = await db
    .prepare("SELECT sort_key FROM tasks WHERE list_id = ? ORDER BY sort_key DESC LIMIT 1")
    .bind(task.listId)
    .first<{ sort_key: string }>();
  const sortKey = nextSortKey(last?.sort_key ?? null);

  const inserted = await db
    .prepare(
      `INSERT OR IGNORE INTO tasks
         (id, list_id, title, notes, due_at, due_time_zone, start_at, reminder_at,
          importance, recurrence_rule, recurrence_time_zone, series_id, occurrence_due_at,
          sort_key, version, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
    )
    .bind(
      id,
      task.listId,
      task.title,
      task.notes,
      nextDue,
      task.dueTimeZone,
      task.importance,
      task.recurrenceRule,
      task.recurrenceTimeZone,
      task.seriesId,
      nextDue,
      sortKey,
      task.createdBy,
      now,
      now,
    )
    .run();

  if ((inserted.meta.changes ?? 0) === 0) {
    return;
  }

  const steps = await stepsForTask(db, task.id);

  for (const step of steps) {
    await db
      .prepare(
        "INSERT INTO task_steps (id, task_id, title, is_completed, sort_key, version, created_at, updated_at) VALUES (?, ?, ?, 0, ?, 1, ?, ?)",
      )
      .bind(crypto.randomUUID(), id, step.title, step.sortKey, now, now)
      .run();
  }
}

export async function reorderTask(
  db: D1Database,
  userId: string,
  taskId: string,
  input: ReorderTaskInput,
): Promise<TaskWriteResult> {
  const access = await taskForMember(db, taskId, userId);

  if (!access) {
    return { ok: false, reason: "not_found" };
  }

  if (!canWrite(access.role)) {
    return { ok: false, reason: "forbidden" };
  }

  if (access.task.version !== input.expectedVersion) {
    return { ok: false, reason: "stale", current: toTaskRecord(access.task, []) };
  }

  const now = new Date().toISOString();
  const result = await db
    .prepare(
      `UPDATE tasks
       SET sort_key = ?, version = version + 1, updated_at = ?
       WHERE id = ? AND version = ?`,
    )
    .bind(input.sortKey, now, taskId, input.expectedVersion)
    .run();

  if ((result.meta.changes ?? 0) === 0) {
    return staleTask(db, taskId);
  }

  const task = await readTask(db, taskId);

  return task ? { ok: true, task } : { ok: false, reason: "not_found" };
}

export async function moveTask(
  db: D1Database,
  userId: string,
  taskId: string,
  input: MoveTaskInput,
): Promise<TaskWriteResult> {
  const access = await taskForMember(db, taskId, userId);

  if (!access) {
    return { ok: false, reason: "not_found" };
  }

  if (!canWrite(access.role)) {
    return { ok: false, reason: "forbidden" };
  }

  if (access.task.version !== input.expectedVersion) {
    return { ok: false, reason: "stale", current: toTaskRecord(access.task, []) };
  }

  if (!canMoveTask(access.task.recurrence_rule)) {
    return { ok: false, reason: "recurring" };
  }

  if (input.targetListId === access.task.list_id) {
    return { ok: false, reason: "same_list" };
  }

  const target = await getListForUser(db, input.targetListId, userId);

  if (!target.ok) {
    return { ok: false, reason: "not_found" };
  }

  if (!canWrite(target.list.role)) {
    return { ok: false, reason: "forbidden" };
  }

  const last = await db
    .prepare("SELECT sort_key FROM tasks WHERE list_id = ? ORDER BY sort_key DESC LIMIT 1")
    .bind(input.targetListId)
    .first<{ sort_key: string }>();
  const sortKey = input.sortKey ?? nextSortKey(last?.sort_key ?? null);
  const now = new Date().toISOString();
  const result = await db
    .prepare(
      `UPDATE tasks
       SET list_id = ?, sort_key = ?, version = version + 1, updated_at = ?
       WHERE id = ? AND version = ?`,
    )
    .bind(input.targetListId, sortKey, now, taskId, input.expectedVersion)
    .run();

  if ((result.meta.changes ?? 0) === 0) {
    return staleTask(db, taskId);
  }

  const task = await readTask(db, taskId);

  return task ? { ok: true, task } : { ok: false, reason: "not_found" };
}

export async function deleteTask(
  db: D1Database,
  userId: string,
  taskId: string,
  bucket?: R2Bucket,
): Promise<DeleteResult> {
  const access = await taskForMember(db, taskId, userId);

  if (!access) {
    return { ok: false, reason: "not_found" };
  }

  if (!canWrite(access.role)) {
    return { ok: false, reason: "forbidden" };
  }

  const r2Keys = bucket
    ? (
        await db
          .prepare(
            `SELECT a.r2_key
             FROM attachments a
             JOIN tasks t ON t.id = a.task_id
             WHERE t.series_id = ? OR t.id = ?`,
          )
          .bind(access.task.series_id ?? taskId, taskId)
          .all<{ r2_key: string }>()
      ).results.map((row) => row.r2_key)
    : [];

  await tombstoneImportedTask(
    db,
    userId,
    taskId,
    access.task.series_id,
  );

  if (access.task.series_id) {
    await db
      .prepare("DELETE FROM tasks WHERE series_id = ?")
      .bind(access.task.series_id)
      .run();
  } else {
    await db.prepare("DELETE FROM tasks WHERE id = ?").bind(taskId).run();
  }

  if (bucket && r2Keys.length) {
    await bucket.delete(r2Keys).catch(() => undefined);
  }

  return { ok: true };
}

export async function createStep(
  db: D1Database,
  userId: string,
  taskId: string,
  input: CreateStepInput,
): Promise<StepWriteResult> {
  const access = await taskForMember(db, taskId, userId);

  if (!access) {
    return { ok: false, reason: "not_found" };
  }

  if (!canWrite(access.role)) {
    return { ok: false, reason: "forbidden" };
  }

  const count = await db
    .prepare("SELECT COUNT(*) AS total FROM task_steps WHERE task_id = ?")
    .bind(taskId)
    .first<{ total: number }>();

  if (stepCapReached(count?.total ?? 0)) {
    return { ok: false, reason: "limit" };
  }

  const stepId = input.id ?? crypto.randomUUID();
  const existing = await db
    .prepare("SELECT id FROM task_steps WHERE id = ?")
    .bind(stepId)
    .first<{ id: string }>();

  if (existing) {
    return { ok: false, reason: "conflict" };
  }

  const last = await db
    .prepare("SELECT sort_key FROM task_steps WHERE task_id = ? ORDER BY sort_key DESC LIMIT 1")
    .bind(taskId)
    .first<{ sort_key: string }>();
  const sortKey = input.sortKey ?? nextSortKey(last?.sort_key ?? null);
  const now = new Date().toISOString();

  await db
    .prepare(
      `INSERT INTO task_steps
         (id, task_id, title, is_completed, sort_key, version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
    )
    .bind(
      stepId,
      taskId,
      input.title.trim(),
      input.isCompleted ? 1 : 0,
      sortKey,
      now,
      now,
    )
    .run();

  const step = await readStep(db, stepId);

  if (!step) {
    throw new Error("step_create_readback_failed");
  }

  return { ok: true, step };
}

export async function updateStep(
  db: D1Database,
  userId: string,
  stepId: string,
  input: UpdateStepInput,
): Promise<StepWriteResult> {
  const access = await stepForMember(db, stepId, userId);

  if (!access) {
    return { ok: false, reason: "not_found" };
  }

  if (!canWrite(access.role)) {
    return { ok: false, reason: "forbidden" };
  }

  if (access.step.version !== input.expectedVersion) {
    return { ok: false, reason: "stale", current: toStepRecord(access.step) };
  }

  const now = new Date().toISOString();
  const assignments = ["version = version + 1", "updated_at = ?"];
  const values: (string | number)[] = [now];

  if (input.title !== undefined) {
    assignments.push("title = ?");
    values.push(input.title.trim());
  }

  if (input.isCompleted !== undefined) {
    assignments.push("is_completed = ?");
    values.push(input.isCompleted ? 1 : 0);
  }

  if (input.sortKey !== undefined) {
    assignments.push("sort_key = ?");
    values.push(input.sortKey);
  }

  const result = await db
    .prepare(
      `UPDATE task_steps SET ${assignments.join(", ")} WHERE id = ? AND version = ?`,
    )
    .bind(...values, stepId, input.expectedVersion)
    .run();

  if ((result.meta.changes ?? 0) === 0) {
    return staleStep(db, stepId);
  }

  const step = await readStep(db, stepId);

  return step ? { ok: true, step } : { ok: false, reason: "not_found" };
}

export async function deleteStep(
  db: D1Database,
  userId: string,
  stepId: string,
): Promise<DeleteResult> {
  const access = await stepForMember(db, stepId, userId);

  if (!access) {
    return { ok: false, reason: "not_found" };
  }

  if (!canWrite(access.role)) {
    return { ok: false, reason: "forbidden" };
  }

  await tombstoneImportedEntity(db, userId, "step", stepId);
  await db.prepare("DELETE FROM task_steps WHERE id = ?").bind(stepId).run();

  return { ok: true };
}
