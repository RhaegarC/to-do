import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

/*
 * Canonical D1 schema for v1. PRD §9 is the source of truth.
 *
 * D1 constraints that shape this file:
 * - Foreign keys are always enforced; cascades are the deletion mechanism.
 * - Text/BLOB values are capped at 2 MB. Notes are capped well below that.
 * - Queries bind at most 100 parameters; bulk work is chunked by callers.
 * - The database is capped at 10 GB on Workers Paid; attachments live in R2.
 *
 * Timestamps are ISO-8601 UTC strings. Database defaults use SQLite's
 * strftime so a row gets a valid timestamp even when a caller omits it.
 */
const timestampDefault = () => sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`;

export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    entra_tid: text("entra_tid").notNull(),
    entra_oid: text("entra_oid").notNull(),
    email: text("email"),
    display_name: text("display_name").notNull(),
    created_at: text("created_at").notNull().default(timestampDefault()),
    updated_at: text("updated_at").notNull().default(timestampDefault()),
    last_seen_at: text("last_seen_at"),
  },
  (table) => [
    uniqueIndex("users_entra_identity_idx").on(table.entra_tid, table.entra_oid),
    index("users_email_idx").on(table.email),
  ],
);

export const lists = sqliteTable(
  "lists",
  {
    id: text("id").primaryKey(),
    owner_user_id: text("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    sort_key: text("sort_key").notNull(),
    is_default: integer("is_default", { mode: "boolean" }).notNull().default(false),
    imported_from_shared: integer("imported_from_shared", { mode: "boolean" })
      .notNull()
      .default(false),
    graph_list_id: text("graph_list_id"),
    version: integer("version").notNull().default(1),
    created_at: text("created_at").notNull().default(timestampDefault()),
    updated_at: text("updated_at").notNull().default(timestampDefault()),
  },
  (table) => [
    index("lists_owner_sort_idx").on(table.owner_user_id, table.sort_key),
    check("lists_name_length_check", sql`length(${table.name}) between 1 and 200`),
    check("lists_sort_key_length_check", sql`length(${table.sort_key}) between 1 and 255`),
  ],
);

export const userSettings = sqliteTable(
  "user_settings",
  {
    user_id: text("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    time_zone: text("time_zone").notNull().default("UTC"),
    theme: text("theme").notNull().default("system"),
    first_day_of_week: integer("first_day_of_week").notNull().default(0),
    default_list_id: text("default_list_id").references(() => lists.id, {
      onDelete: "set null",
    }),
    created_at: text("created_at").notNull().default(timestampDefault()),
    updated_at: text("updated_at").notNull().default(timestampDefault()),
  },
  (table) => [
    check("user_settings_theme_check", sql`${table.theme} in ('light', 'dark', 'system')`),
  ],
);

export const listMembers = sqliteTable(
  "list_members",
  {
    list_id: text("list_id")
      .notNull()
      .references(() => lists.id, { onDelete: "cascade" }),
    user_id: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    joined_at: text("joined_at").notNull().default(timestampDefault()),
  },
  (table) => [
    primaryKey({ columns: [table.list_id, table.user_id] }),
    index("list_members_user_idx").on(table.user_id),
    uniqueIndex("list_members_one_owner_idx")
      .on(table.list_id)
      .where(sql`${table.role} = 'owner'`),
    check("list_members_role_check", sql`${table.role} in ('owner', 'editor')`),
  ],
);

export const listInvites = sqliteTable(
  "list_invites",
  {
    id: text("id").primaryKey(),
    list_id: text("list_id")
      .notNull()
      .references(() => lists.id, { onDelete: "cascade" }),
    invited_email: text("invited_email").notNull(),
    role: text("role").notNull(),
    token_hash: text("token_hash").notNull(),
    invited_by: text("invited_by").references(() => users.id, { onDelete: "set null" }),
    created_at: text("created_at").notNull().default(timestampDefault()),
    expires_at: text("expires_at").notNull(),
    revoked_at: text("revoked_at"),
    accepted_at: text("accepted_at"),
    accepted_by: text("accepted_by").references(() => users.id, { onDelete: "set null" }),
  },
  (table) => [
    uniqueIndex("list_invites_token_hash_idx").on(table.token_hash),
    index("list_invites_list_idx").on(table.list_id),
    index("list_invites_email_idx").on(table.invited_email),
    check("list_invites_role_check", sql`${table.role} = 'editor'`),
  ],
);

export const tasks = sqliteTable(
  "tasks",
  {
    id: text("id").primaryKey(),
    list_id: text("list_id")
      .notNull()
      .references(() => lists.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    notes: text("notes").notNull().default(""),
    due_at: text("due_at"),
    due_time_zone: text("due_time_zone"),
    start_at: text("start_at"),
    reminder_at: text("reminder_at"),
    importance: text("importance").notNull().default("normal"),
    completed_at: text("completed_at"),
    completed_by: text("completed_by").references(() => users.id, { onDelete: "set null" }),
    recurrence_raw: text("recurrence_raw"),
    recurrence_rule: text("recurrence_rule"),
    recurrence_time_zone: text("recurrence_time_zone"),
    recurrence_import_status: text("recurrence_import_status").notNull().default("none"),
    series_id: text("series_id"),
    occurrence_due_at: text("occurrence_due_at"),
    sort_key: text("sort_key").notNull(),
    version: integer("version").notNull().default(1),
    created_by: text("created_by").references(() => users.id, { onDelete: "set null" }),
    created_at: text("created_at").notNull().default(timestampDefault()),
    updated_at: text("updated_at").notNull().default(timestampDefault()),
    graph_task_id: text("graph_task_id"),
  },
  (table) => [
    index("tasks_list_completed_idx").on(table.list_id, table.completed_at),
    index("tasks_list_sort_idx").on(table.list_id, table.sort_key),
    index("tasks_completed_idx").on(table.completed_at),
    index("tasks_series_idx").on(table.series_id),
    uniqueIndex("tasks_series_occurrence_idx")
      .on(table.series_id, table.occurrence_due_at)
      .where(sql`${table.series_id} is not null`),
    check("tasks_title_length_check", sql`length(${table.title}) between 1 and 1000`),
    check("tasks_notes_length_check", sql`length(${table.notes}) <= 100000`),
    check("tasks_importance_check", sql`${table.importance} in ('low', 'normal', 'high')`),
    check(
      "tasks_recurrence_import_status_check",
      sql`${table.recurrence_import_status} in ('none', 'ok', 'unsupported')`,
    ),
    check("tasks_sort_key_length_check", sql`length(${table.sort_key}) between 1 and 255`),
  ],
);

export const taskSteps = sqliteTable(
  "task_steps",
  {
    id: text("id").primaryKey(),
    task_id: text("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    is_completed: integer("is_completed", { mode: "boolean" }).notNull().default(false),
    sort_key: text("sort_key").notNull(),
    version: integer("version").notNull().default(1),
    created_at: text("created_at").notNull().default(timestampDefault()),
    updated_at: text("updated_at").notNull().default(timestampDefault()),
    graph_checklist_item_id: text("graph_checklist_item_id"),
  },
  (table) => [
    index("task_steps_task_idx").on(table.task_id),
    check("task_steps_title_length_check", sql`length(${table.title}) between 1 and 500`),
    check("task_steps_sort_key_length_check", sql`length(${table.sort_key}) between 1 and 255`),
  ],
);

export const taskLinkedResources = sqliteTable(
  "task_linked_resources",
  {
    id: text("id").primaryKey(),
    task_id: text("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    application_name: text("application_name"),
    display_name: text("display_name"),
    url: text("url").notNull(),
    graph_linked_resource_id: text("graph_linked_resource_id"),
    created_at: text("created_at").notNull().default(timestampDefault()),
  },
  (table) => [index("task_linked_resources_task_idx").on(table.task_id)],
);

export const myDay = sqliteTable(
  "my_day",
  {
    user_id: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    task_id: text("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    created_at: text("created_at").notNull().default(timestampDefault()),
  },
  (table) => [
    primaryKey({ columns: [table.user_id, table.task_id, table.day] }),
    index("my_day_user_day_idx").on(table.user_id, table.day),
  ],
);

export const attachments = sqliteTable(
  "attachments",
  {
    id: text("id").primaryKey(),
    task_id: text("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    uploaded_by: text("uploaded_by").references(() => users.id, { onDelete: "set null" }),
    r2_key: text("r2_key").notNull(),
    file_name: text("file_name").notNull(),
    content_type: text("content_type").notNull(),
    size_bytes: integer("size_bytes").notNull(),
    import_status: text("import_status").notNull().default("local"),
    graph_attachment_id: text("graph_attachment_id"),
    created_at: text("created_at").notNull().default(timestampDefault()),
  },
  (table) => [
    index("attachments_task_idx").on(table.task_id),
    uniqueIndex("attachments_r2_key_idx").on(table.r2_key),
    check("attachments_file_name_length_check", sql`length(${table.file_name}) between 1 and 255`),
    check("attachments_size_bytes_check", sql`${table.size_bytes} between 0 and 26214400`),
    check(
      "attachments_import_status_check",
      sql`${table.import_status} in ('local', 'ready', 'skipped_too_large', 'skipped_error')`,
    ),
  ],
);

export const importJobs = sqliteTable(
  "import_jobs",
  {
    id: text("id").primaryKey(),
    user_id: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status").notNull(),
    include_shared: integer("include_shared", { mode: "boolean" }).notNull().default(false),
    phase: text("phase").notNull(),
    cursor: text("cursor"),
    tick_lock: text("tick_lock"),
    counts: text("counts").notNull().default("{}"),
    summary: text("summary"),
    error: text("error"),
    started_at: text("started_at").notNull().default(timestampDefault()),
    updated_at: text("updated_at").notNull().default(timestampDefault()),
    completed_at: text("completed_at"),
  },
  (table) => [
    index("import_jobs_user_started_idx").on(table.user_id, table.started_at),
    uniqueIndex("import_jobs_one_running_idx")
      .on(table.user_id)
      .where(sql`${table.status} = 'running'`),
    check(
      "import_jobs_status_check",
      sql`${table.status} in ('running', 'paused', 'completed', 'failed', 'cancelled')`,
    ),
  ],
);

export const graphImportMap = sqliteTable(
  "graph_import_map",
  {
    user_id: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    entity_type: text("entity_type").notNull(),
    graph_id: text("graph_id").notNull(),
    local_id: text("local_id").notNull(),
    imported_at: text("imported_at").notNull().default(timestampDefault()),
  },
  (table) => [
    primaryKey({ columns: [table.user_id, table.entity_type, table.graph_id] }),
    index("graph_import_map_user_local_idx").on(table.user_id, table.local_id),
    check(
      "graph_import_map_entity_type_check",
      sql`${table.entity_type} in ('list', 'task', 'step', 'attachment', 'linked_resource')`,
    ),
  ],
);

export const graphTombstones = sqliteTable(
  "graph_tombstones",
  {
    user_id: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    entity_type: text("entity_type").notNull(),
    graph_id: text("graph_id").notNull(),
    deleted_at: text("deleted_at").notNull().default(timestampDefault()),
  },
  (table) => [
    primaryKey({ columns: [table.user_id, table.entity_type, table.graph_id] }),
    check(
      "graph_tombstones_entity_type_check",
      sql`${table.entity_type} in ('list', 'task', 'step', 'attachment', 'linked_resource')`,
    ),
  ],
);

export const rateLimitCounters = sqliteTable(
  "rate_limit_counters",
  {
    key: text("key").primaryKey(),
    window_start: integer("window_start").notNull(),
    count: integer("count").notNull().default(0),
  },
  (table) => [index("rate_limit_counters_window_idx").on(table.window_start)],
);

export const exportEvents = sqliteTable(
  "export_events",
  {
    id: text("id").primaryKey(),
    user_id: text("user_id").references(() => users.id, { onDelete: "set null" }),
    created_at: text("created_at").notNull().default(timestampDefault()),
    list_count: integer("list_count").notNull(),
    task_count: integer("task_count").notNull(),
    attachment_count: integer("attachment_count").notNull(),
  },
  (table) => [index("export_events_created_idx").on(table.created_at)],
);
