export type ExportSettings = {
  timeZone: string;
  theme: string;
  firstDayOfWeek: number;
  defaultListId: string | null;
};

export type ExportStep = {
  id: string;
  title: string;
  isCompleted: boolean;
  sortKey: string;
  graphChecklistItemId: string | null;
};

export type ExportLinkedResource = {
  id: string;
  applicationName: string | null;
  displayName: string | null;
  url: string;
  graphLinkedResourceId: string | null;
};

export type ExportAttachmentMeta = {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  importStatus: string;
  graphAttachmentId: string | null;
  createdAt: string;
};

export type ExportTask = {
  id: string;
  listId: string;
  title: string;
  notes: string;
  dueAt: string | null;
  dueTimeZone: string | null;
  startAt: string | null;
  reminderAt: string | null;
  importance: string;
  completedAt: string | null;
  completedBy: string | null;
  recurrenceRaw: string | null;
  recurrenceRule: string | null;
  recurrenceTimeZone: string | null;
  recurrenceImportStatus: string;
  seriesId: string | null;
  occurrenceDueAt: string | null;
  sortKey: string;
  version: number;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  graphTaskId: string | null;
  steps: ExportStep[];
  linkedResources: ExportLinkedResource[];
  attachments: ExportAttachmentMeta[];
};

export type ExportList = {
  id: string;
  name: string;
  sortKey: string;
  isDefault: boolean;
  importedFromShared: boolean;
  role: string;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
  tasks: ExportTask[];
};

export type ExportPayload = {
  version: 1;
  exportedAt: string;
  user: {
    id: string;
    email: string | null;
    displayName: string;
    createdAt: string;
    lastSeenAt: string | null;
  };
  settings: ExportSettings | null;
  memberships: Array<{ listId: string; role: string; joinedAt: string }>;
  lists: ExportList[];
};

export type ExportCounts = {
  lists: number;
  tasks: number;
  attachments: number;
};

export type ExportCollection = {
  payload: ExportPayload;
  counts: ExportCounts;
};

type ListRow = {
  id: string;
  name: string;
  sort_key: string;
  is_default: number;
  imported_from_shared: number;
  role: string;
  member_count: number;
  created_at: string;
  updated_at: string;
  joined_at: string;
};

type TaskRow = {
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
  recurrence_raw: string | null;
  recurrence_rule: string | null;
  recurrence_time_zone: string | null;
  recurrence_import_status: string;
  series_id: string | null;
  occurrence_due_at: string | null;
  sort_key: string;
  version: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  graph_task_id: string | null;
};

type StepRow = {
  id: string;
  task_id: string;
  title: string;
  is_completed: number;
  sort_key: string;
  graph_checklist_item_id: string | null;
};

type LinkRow = {
  id: string;
  task_id: string;
  application_name: string | null;
  display_name: string | null;
  url: string;
  graph_linked_resource_id: string | null;
};

type AttachmentRow = {
  id: string;
  task_id: string;
  file_name: string;
  content_type: string;
  size_bytes: number;
  import_status: string;
  graph_attachment_id: string | null;
  created_at: string;
};

export async function collectExport(
  db: D1Database,
  userId: string,
  now = new Date(),
): Promise<ExportCollection | null> {
  const user = await db
    .prepare(
      "SELECT id, email, display_name, created_at, last_seen_at FROM users WHERE id = ?",
    )
    .bind(userId)
    .first<{
      id: string;
      email: string | null;
      display_name: string;
      created_at: string;
      last_seen_at: string | null;
    }>();

  if (!user) {
    return null;
  }

  const settings = await db
    .prepare(
      "SELECT time_zone, theme, first_day_of_week, default_list_id FROM user_settings WHERE user_id = ?",
    )
    .bind(userId)
    .first<{
      time_zone: string;
      theme: string;
      first_day_of_week: number;
      default_list_id: string | null;
    }>();
  const listRows = await db
    .prepare(
      `SELECT l.id, l.name, l.sort_key, l.is_default, l.imported_from_shared,
              l.created_at, l.updated_at, m.role, m.joined_at,
              (SELECT COUNT(*) FROM list_members m2 WHERE m2.list_id = l.id) AS member_count
       FROM lists l
       JOIN list_members m ON m.list_id = l.id
       WHERE m.user_id = ?
       ORDER BY l.sort_key ASC, l.created_at ASC, l.id ASC`,
    )
    .bind(userId)
    .all<ListRow>();
  const taskRows = await db
    .prepare(
      `SELECT t.*
       FROM tasks t
       JOIN list_members m ON m.list_id = t.list_id
       WHERE m.user_id = ?
       ORDER BY t.list_id ASC, t.sort_key ASC, t.created_at ASC`,
    )
    .bind(userId)
    .all<TaskRow>();
  const stepRows = await db
    .prepare(
      `SELECT s.id, s.task_id, s.title, s.is_completed, s.sort_key, s.graph_checklist_item_id
       FROM task_steps s
       JOIN tasks t ON t.id = s.task_id
       JOIN list_members m ON m.list_id = t.list_id
       WHERE m.user_id = ?
       ORDER BY s.task_id ASC, s.sort_key ASC`,
    )
    .bind(userId)
    .all<StepRow>();
  const linkRows = await db
    .prepare(
      `SELECT r.id, r.task_id, r.application_name, r.display_name, r.url,
              r.graph_linked_resource_id
       FROM task_linked_resources r
       JOIN tasks t ON t.id = r.task_id
       JOIN list_members m ON m.list_id = t.list_id
       WHERE m.user_id = ?
       ORDER BY r.task_id ASC, r.created_at ASC`,
    )
    .bind(userId)
    .all<LinkRow>();
  const attachmentRows = await db
    .prepare(
      `SELECT a.id, a.task_id, a.file_name, a.content_type, a.size_bytes,
              a.import_status, a.graph_attachment_id, a.created_at
       FROM attachments a
       JOIN tasks t ON t.id = a.task_id
       JOIN list_members m ON m.list_id = t.list_id
       WHERE m.user_id = ?
       ORDER BY a.task_id ASC, a.created_at ASC`,
    )
    .bind(userId)
    .all<AttachmentRow>();

  const stepsByTask = new Map<string, ExportStep[]>();
  const linksByTask = new Map<string, ExportLinkedResource[]>();
  const attachmentsByTask = new Map<string, ExportAttachmentMeta[]>();

  for (const step of stepRows.results) {
    const list = stepsByTask.get(step.task_id) ?? [];
    list.push({
      id: step.id,
      title: step.title,
      isCompleted: step.is_completed === 1,
      sortKey: step.sort_key,
      graphChecklistItemId: step.graph_checklist_item_id,
    });
    stepsByTask.set(step.task_id, list);
  }

  for (const link of linkRows.results) {
    const list = linksByTask.get(link.task_id) ?? [];
    list.push({
      id: link.id,
      applicationName: link.application_name,
      displayName: link.display_name,
      url: link.url,
      graphLinkedResourceId: link.graph_linked_resource_id,
    });
    linksByTask.set(link.task_id, list);
  }

  for (const attachment of attachmentRows.results) {
    const list = attachmentsByTask.get(attachment.task_id) ?? [];
    list.push({
      id: attachment.id,
      fileName: attachment.file_name,
      contentType: attachment.content_type,
      sizeBytes: attachment.size_bytes,
      importStatus: attachment.import_status,
      graphAttachmentId: attachment.graph_attachment_id,
      createdAt: attachment.created_at,
    });
    attachmentsByTask.set(attachment.task_id, list);
  }

  const tasksByList = new Map<string, ExportTask[]>();

  for (const task of taskRows.results) {
    const list = tasksByList.get(task.list_id) ?? [];
    list.push({
      id: task.id,
      listId: task.list_id,
      title: task.title,
      notes: task.notes,
      dueAt: task.due_at,
      dueTimeZone: task.due_time_zone,
      startAt: task.start_at,
      reminderAt: task.reminder_at,
      importance: task.importance,
      completedAt: task.completed_at,
      completedBy: task.completed_by,
      recurrenceRaw: task.recurrence_raw,
      recurrenceRule: task.recurrence_rule,
      recurrenceTimeZone: task.recurrence_time_zone,
      recurrenceImportStatus: task.recurrence_import_status,
      seriesId: task.series_id,
      occurrenceDueAt: task.occurrence_due_at,
      sortKey: task.sort_key,
      version: task.version,
      createdBy: task.created_by,
      createdAt: task.created_at,
      updatedAt: task.updated_at,
      graphTaskId: task.graph_task_id,
      steps: stepsByTask.get(task.id) ?? [],
      linkedResources: linksByTask.get(task.id) ?? [],
      attachments: attachmentsByTask.get(task.id) ?? [],
    });
    tasksByList.set(task.list_id, list);
  }

  const lists: ExportList[] = listRows.results.map((list) => ({
    id: list.id,
    name: list.name,
    sortKey: list.sort_key,
    isDefault: list.is_default === 1,
    importedFromShared: list.imported_from_shared === 1,
    role: list.role,
    memberCount: list.member_count,
    createdAt: list.created_at,
    updatedAt: list.updated_at,
    tasks: tasksByList.get(list.id) ?? [],
  }));

  return {
    payload: {
      version: 1,
      exportedAt: now.toISOString(),
      user: {
        id: user.id,
        email: user.email,
        displayName: user.display_name,
        createdAt: user.created_at,
        lastSeenAt: user.last_seen_at,
      },
      settings: settings
        ? {
            timeZone: settings.time_zone,
            theme: settings.theme,
            firstDayOfWeek: settings.first_day_of_week,
            defaultListId: settings.default_list_id,
          }
        : null,
      memberships: listRows.results.map((list) => ({
        listId: list.id,
        role: list.role,
        joinedAt: list.joined_at,
      })),
      lists,
    },
    counts: {
      lists: lists.length,
      tasks: taskRows.results.length,
      attachments: attachmentRows.results.length,
    },
  };
}

const EXPORT_WINDOW_MS = 60 * 60_000;

export async function exportRetryAfter(
  db: D1Database,
  userId: string,
  now = Date.now(),
): Promise<number | null> {
  const last = await db
    .prepare(
      "SELECT created_at FROM export_events WHERE user_id = ? ORDER BY created_at DESC LIMIT 1",
    )
    .bind(userId)
    .first<{ created_at: string }>();

  if (!last) {
    return null;
  }

  const elapsed = now - new Date(last.created_at).getTime();

  if (elapsed >= EXPORT_WINDOW_MS) {
    return null;
  }

  return Math.max(1, Math.ceil((EXPORT_WINDOW_MS - elapsed) / 1000));
}

export async function recordExport(
  db: D1Database,
  userId: string,
  counts: ExportCounts,
  now = new Date(),
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO export_events
         (id, user_id, created_at, list_count, task_count, attachment_count)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      crypto.randomUUID(),
      userId,
      now.toISOString(),
      counts.lists,
      counts.tasks,
      counts.attachments,
    )
    .run();
}
