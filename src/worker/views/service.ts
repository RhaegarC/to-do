import {
  addDaysToDateKey,
  dateGroupLabel,
  dateKeyInTimeZone,
  isOverdueDate,
  todayInTimeZone,
  type SmartView,
} from "../../shared/views";
import type { ListRole } from "../lists/service";
import {
  getTaskForUser,
  toStepRecord,
  toTaskRecord,
  type StepRecord,
  type StepRow,
  type TaskRecord,
  type TaskRow,
} from "../tasks/service";

export type ViewTask = TaskRecord & {
  listName: string;
  listRole: ListRole;
};

export type ViewGroup = {
  key: string;
  label: string;
  tasks: ViewTask[];
};

export type ViewResult = {
  ok: true;
  view: SmartView;
  groups: ViewGroup[];
  nextCursor: string | null;
};

export type ViewOptions = {
  limit?: number;
  cursor?: string | null;
};

export type ViewFailure = { ok: false; reason: "invalid_cursor" };

type ViewRow = TaskRow & {
  list_name: string;
  list_sort_key: string;
  role: string;
};

const VIEW_TASK_COLUMNS = `
  t.id, t.list_id, t.title, t.notes, t.due_at, t.due_time_zone, t.start_at,
  t.reminder_at, t.importance, t.completed_at, t.completed_by,
  t.recurrence_rule, t.recurrence_time_zone, t.series_id, t.sort_key, t.version,
  t.created_by, t.created_at, t.updated_at, l.name AS list_name,
  l.sort_key AS list_sort_key, m.role
`;

function role(value: string): ListRole {
  if (value === "owner" || value === "editor" || value === "viewer") {
    return value;
  }

  throw new Error("invalid_list_role");
}

async function userTimeZone(db: D1Database, userId: string): Promise<string> {
  const row = await db
    .prepare("SELECT time_zone FROM user_settings WHERE user_id = ?")
    .bind(userId)
    .first<{ time_zone: string }>();

  return row?.time_zone ?? "UTC";
}

async function stepsForUser(
  db: D1Database,
  userId: string,
): Promise<Map<string, StepRecord[]>> {
  const rows = await db
    .prepare(
      `SELECT s.id, s.task_id, s.title, s.is_completed, s.sort_key, s.version,
              s.created_at, s.updated_at
       FROM task_steps s
       JOIN tasks t ON t.id = s.task_id
       JOIN list_members m ON m.list_id = t.list_id
       WHERE m.user_id = ?
       ORDER BY s.sort_key ASC, s.created_at ASC, s.id ASC`,
    )
    .bind(userId)
    .all<StepRow>();
  const grouped = new Map<string, StepRecord[]>();

  for (const row of rows.results) {
    const steps = grouped.get(row.task_id) ?? [];
    steps.push(toStepRecord(row));
    grouped.set(row.task_id, steps);
  }

  return grouped;
}

function mapTask(row: ViewRow, steps: Map<string, StepRecord[]>): ViewTask {
  return {
    ...toTaskRecord(row, steps.get(row.id) ?? []),
    listName: row.list_name,
    listRole: role(row.role),
  };
}

async function queryTasks(
  db: D1Database,
  sql: string,
  bindings: (string | number)[],
  userId: string,
): Promise<ViewTask[]> {
  const rows = await db.prepare(sql).bind(...bindings).all<ViewRow>();
  const steps = await stepsForUser(db, userId);

  return rows.results.map((row) => mapTask(row, steps));
}

function groupByList(tasks: ViewTask[]): ViewGroup[] {
  const groups = new Map<string, ViewGroup>();

  for (const task of tasks) {
    const key = `list:${task.listId}`;
    const existing = groups.get(key);

    if (existing) {
      existing.tasks.push(task);
    } else {
      groups.set(key, { key, label: task.listName, tasks: [task] });
    }
  }

  return [...groups.values()];
}

function groupPlanned(tasks: ViewTask[], timeZone: string): ViewGroup[] {
  const today = todayInTimeZone(timeZone);
  const groups = new Map<string, ViewGroup>();

  for (const task of tasks) {
    if (!task.dueAt) {
      continue;
    }

    const dueDate = dateKeyInTimeZone(task.dueAt, timeZone);
    const key = isOverdueDate(dueDate, today) ? "overdue" : dueDate;
    const label = key === "overdue" ? "Overdue" : dateGroupLabel(dueDate, today);
    const existing = groups.get(key);

    if (existing) {
      existing.tasks.push(task);
    } else {
      groups.set(key, { key, label, tasks: [task] });
    }
  }

  return [...groups.values()].sort((left, right) => {
    if (left.key === "overdue") {
      return -1;
    }

    if (right.key === "overdue") {
      return 1;
    }

    return left.key.localeCompare(right.key);
  });
}

function encodeCursor(task: ViewTask): string {
  return btoa(`${task.completedAt ?? ""}|${task.id}`);
}

function decodeCursor(cursor: string): { completedAt: string; id: string } | null {
  try {
    const [completedAt, id] = atob(cursor).split("|");

    if (!completedAt || !id) {
      return null;
    }

    return { completedAt, id };
  } catch {
    return null;
  }
}

export async function getView(
  db: D1Database,
  userId: string,
  view: SmartView,
  options: ViewOptions = {},
): Promise<ViewResult | ViewFailure> {
  const timeZone = await userTimeZone(db, userId);
  const base = `SELECT ${VIEW_TASK_COLUMNS}
    FROM tasks t
    JOIN lists l ON l.id = t.list_id
    JOIN list_members m ON m.list_id = t.list_id`;

  if (view === "my-day") {
    const today = todayInTimeZone(timeZone);
    const rows = await queryTasks(
      db,
      `${base}
       JOIN my_day d ON d.task_id = t.id AND d.user_id = ? AND d.day = ?
       WHERE m.user_id = ?
       ORDER BY t.sort_key ASC, t.created_at ASC, t.id ASC`,
      [userId, today, userId],
      userId,
    );

    return {
      ok: true,
      view,
      groups: rows.length ? [{ key: "my-day", label: "My Day", tasks: rows }] : [],
      nextCursor: null,
    };
  }

  if (view === "planned") {
    const rows = await queryTasks(
      db,
      `${base}
       WHERE m.user_id = ? AND t.completed_at IS NULL AND t.due_at IS NOT NULL
       ORDER BY t.due_at ASC, t.sort_key ASC, t.id ASC`,
      [userId],
      userId,
    );

    return { ok: true, view, groups: groupPlanned(rows, timeZone), nextCursor: null };
  }

  if (view === "important") {
    const rows = await queryTasks(
      db,
      `${base}
       WHERE m.user_id = ? AND t.completed_at IS NULL AND t.importance = 'high'
       ORDER BY l.sort_key ASC, t.sort_key ASC, t.id ASC`,
      [userId],
      userId,
    );

    return {
      ok: true,
      view,
      groups: rows.length ? [{ key: "important", label: "Important", tasks: rows }] : [],
      nextCursor: null,
    };
  }

  if (view === "tasks") {
    const rows = await queryTasks(
      db,
      `${base}
       WHERE m.user_id = ? AND t.completed_at IS NULL
       ORDER BY l.sort_key ASC, t.sort_key ASC, t.id ASC`,
      [userId],
      userId,
    );

    return { ok: true, view, groups: groupByList(rows), nextCursor: null };
  }

  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
  const where = ["m.user_id = ?", "t.completed_at IS NOT NULL"];
  const bindings: (string | number)[] = [userId];

  if (options.cursor) {
    const cursor = decodeCursor(options.cursor);

    if (!cursor) {
      return { ok: false, reason: "invalid_cursor" };
    }

    where.push(
      "(t.completed_at < ? OR (t.completed_at = ? AND t.id < ?))",
    );
    bindings.push(cursor.completedAt, cursor.completedAt, cursor.id);
  }

  bindings.push(limit + 1);
  const rows = await queryTasks(
    db,
    `${base}
     WHERE ${where.join(" AND ")}
     ORDER BY t.completed_at DESC, t.id DESC
     LIMIT ?`,
    bindings,
    userId,
  );
  const hasMore = rows.length > limit;
  const tasks = hasMore ? rows.slice(0, limit) : rows;
  const last = tasks[tasks.length - 1];

  return {
    ok: true,
    view,
    groups: tasks.length ? [{ key: "completed", label: "Completed", tasks }] : [],
    nextCursor: hasMore && last ? encodeCursor(last) : null,
  };
}

export async function addToMyDay(
  db: D1Database,
  userId: string,
  taskId: string,
): Promise<{ ok: true } | { ok: false; reason: "not_found" }> {
  const access = await getTaskForUser(db, taskId, userId);

  if (!access.ok) {
    return { ok: false, reason: "not_found" };
  }

  const timeZone = await userTimeZone(db, userId);
  const day = todayInTimeZone(timeZone);
  const now = new Date().toISOString();

  await db
    .prepare(
      `INSERT INTO my_day (user_id, task_id, day, created_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, task_id, day) DO NOTHING`,
    )
    .bind(userId, taskId, day, now)
    .run();

  return { ok: true };
}

export async function removeFromMyDay(
  db: D1Database,
  userId: string,
  taskId: string,
): Promise<{ ok: true } | { ok: false; reason: "not_found" }> {
  const access = await getTaskForUser(db, taskId, userId);

  if (!access.ok) {
    return { ok: false, reason: "not_found" };
  }

  const timeZone = await userTimeZone(db, userId);
  const day = todayInTimeZone(timeZone);

  await db
    .prepare("DELETE FROM my_day WHERE user_id = ? AND task_id = ? AND day = ?")
    .bind(userId, taskId, day)
    .run();

  return { ok: true };
}

/** Maintenance hook for the feature 23 scheduler; the schema and query land now. */
export async function purgeMyDayBefore(
  db: D1Database,
  cutoffDate: string,
): Promise<number> {
  const result = await db
    .prepare("DELETE FROM my_day WHERE day < ?")
    .bind(cutoffDate)
    .run();

  return result.meta.changes ?? 0;
}

/** Keeps the view grouping honest for tests and future request-level previews. */
export function retentionCutoff(today: string): string {
  return addDaysToDateKey(today, -30);
}
