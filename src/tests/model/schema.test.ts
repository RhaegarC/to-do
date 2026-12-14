import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { getTableConfig, type SQLiteTable } from "drizzle-orm/sqlite-core";
import { describe, expect, it } from "vitest";
import * as schema from "../../worker/db/schema";

const expectedTables: Record<string, string> = {
  users: "users",
  userSettings: "user_settings",
  lists: "lists",
  listMembers: "list_members",
  listInvites: "list_invites",
  tasks: "tasks",
  taskSteps: "task_steps",
  taskLinkedResources: "task_linked_resources",
  myDay: "my_day",
  attachments: "attachments",
  importJobs: "import_jobs",
  graphImportMap: "graph_import_map",
  graphTombstones: "graph_tombstones",
  exportEvents: "export_events",
  rateLimitCounters: "rate_limit_counters",
};

function table(key: string): SQLiteTable {
  const value = (schema as Record<string, unknown>)[key];

  expect(value, `schema.${key}`).toBeDefined();

  return value as SQLiteTable;
}

function columns(key: string) {
  return getTableConfig(table(key)).columns;
}

function column(key: string, name: string) {
  return columns(key).find((item) => item.name === name);
}

function index(key: string, name: string) {
  return getTableConfig(table(key)).indexes.find((item) => item.config.name === name);
}

function check(key: string, name: string) {
  return getTableConfig(table(key)).checks.find((item) => item.name === name);
}

function foreignKey(key: string, columnName: string) {
  return getTableConfig(table(key)).foreignKeys.find((item) =>
    item.reference().columns.some((column) => column.name === columnName),
  );
}

describe("canonical D1 schema", () => {
  it("defines every canonical table", () => {
    for (const [key, name] of Object.entries(expectedTables)) {
      expect(getTableConfig(table(key)).name, key).toBe(name);
    }
  });

  it("defines the canonical users and task columns", () => {
    expect(columns("users").map((item) => item.name)).toEqual(
      expect.arrayContaining([
        "id",
        "entra_tid",
        "entra_oid",
        "email",
        "display_name",
        "created_at",
        "updated_at",
        "last_seen_at",
      ]),
    );

    expect(columns("tasks").map((item) => item.name)).toEqual(
      expect.arrayContaining([
        "id",
        "list_id",
        "title",
        "notes",
        "due_at",
        "due_time_zone",
        "start_at",
        "reminder_at",
        "importance",
        "completed_at",
        "completed_by",
        "recurrence_raw",
        "recurrence_rule",
        "recurrence_time_zone",
        "recurrence_import_status",
        "series_id",
        "occurrence_due_at",
        "sort_key",
        "version",
        "created_by",
        "created_at",
        "updated_at",
        "graph_task_id",
      ]),
    );
  });

  it("enforces the canonical identities and partial unique indexes", () => {
    const identity = index("users", "users_entra_identity_idx");
    expect(identity?.config.unique).toBe(true);
    expect(identity?.config.columns.map((item) => (item as { name: string }).name)).toEqual([
      "entra_tid",
      "entra_oid",
    ]);

    const owner = index("listMembers", "list_members_one_owner_idx");
    expect(owner?.config.unique).toBe(true);
    expect(owner?.config.columns.map((item) => (item as { name: string }).name)).toEqual([
      "list_id",
    ]);
    expect(owner?.config.where).toBeDefined();

    const occurrence = index("tasks", "tasks_series_occurrence_idx");
    expect(occurrence?.config.unique).toBe(true);
    expect(occurrence?.config.columns.map((item) => (item as { name: string }).name)).toEqual([
      "series_id",
      "occurrence_due_at",
    ]);
    expect(occurrence?.config.where).toBeDefined();
  });

  it("defines the canonical indexes, checks, and foreign-key actions", () => {
    expect(index("lists", "lists_owner_sort_idx")).toBeDefined();
    expect(index("tasks", "tasks_list_sort_idx")).toBeDefined();
    expect(index("tasks", "tasks_list_completed_idx")).toBeDefined();
    expect(index("myDay", "my_day_user_day_idx")).toBeDefined();
    expect(index("attachments", "attachments_r2_key_idx")?.config.unique).toBe(true);

    expect(check("listMembers", "list_members_role_check")).toBeDefined();
    expect(check("tasks", "tasks_importance_check")).toBeDefined();
    expect(check("tasks", "tasks_title_length_check")).toBeDefined();
    expect(check("attachments", "attachments_size_bytes_check")).toBeDefined();

    expect(foreignKey("tasks", "list_id")?.onDelete).toBe("cascade");
    expect(foreignKey("tasks", "created_by")?.onDelete).toBe("set null");
    expect(foreignKey("tasks", "completed_by")?.onDelete).toBe("set null");
    expect(foreignKey("attachments", "uploaded_by")?.onDelete).toBe("set null");
    expect(foreignKey("listInvites", "invited_by")?.onDelete).toBe("set null");
    expect(foreignKey("listInvites", "accepted_by")?.onDelete).toBe("set null");
    expect(foreignKey("exportEvents", "user_id")?.onDelete).toBe("set null");
    expect(foreignKey("graphImportMap", "user_id")?.onDelete).toBe("cascade");
    expect(foreignKey("graphTombstones", "user_id")?.onDelete).toBe("cascade");
  });

  it("keys import maps and tombstones by user, entity type, and source id", () => {
    const mapKey = getTableConfig(table("graphImportMap")).primaryKeys[0];
    const tombstoneKey = getTableConfig(table("graphTombstones")).primaryKeys[0];

    expect(mapKey?.columns.map((item) => item.name)).toEqual([
      "user_id",
      "entity_type",
      "graph_id",
    ]);
    expect(tombstoneKey?.columns.map((item) => item.name)).toEqual([
      "user_id",
      "entity_type",
      "graph_id",
    ]);
    expect(check("graphImportMap", "graph_import_map_entity_type_check")).toBeDefined();
    expect(check("graphTombstones", "graph_tombstones_entity_type_check")).toBeDefined();
  });

  it("enforces the canonical database defaults", () => {
    expect(column("userSettings", "time_zone")?.default).toBe("UTC");
    expect(column("userSettings", "theme")?.default).toBe("system");
    expect(column("userSettings", "first_day_of_week")?.default).toBe(0);
    expect(column("lists", "is_default")?.default).toBe(false);
    expect(column("lists", "imported_from_shared")?.default).toBe(false);
    expect(column("lists", "version")?.default).toBe(1);
    expect(column("tasks", "importance")?.default).toBe("normal");
    expect(column("tasks", "recurrence_import_status")?.default).toBe("none");
    expect(column("tasks", "version")?.default).toBe(1);
    expect(column("taskSteps", "is_completed")?.default).toBe(false);
    expect(column("taskSteps", "version")?.default).toBe(1);
    expect(column("attachments", "import_status")?.default).toBe("local");
    expect(column("importJobs", "include_shared")?.default).toBe(false);
    expect(column("importJobs", "counts")?.default).toBe("{}");
    expect(column("tasks", "created_at")?.hasDefault).toBe(true);
    expect(column("tasks", "updated_at")?.hasDefault).toBe(true);
  });

  it("generates the reviewed migration SQL for the critical indexes", () => {
    const sql = readdirSync("migrations")
      .filter((file) => file.endsWith(".sql"))
      .map((file) => readFileSync(join("migrations", file), "utf8"))
      .join("\n");

    expect(sql).toContain("users_entra_identity_idx");
    expect(sql).toContain("list_members_one_owner_idx");
    expect(sql).toContain("tasks_series_occurrence_idx");
    expect(sql).toMatch(/list_members_one_owner_idx[\s\S]*WHERE[\s\S]*owner/i);
    expect(sql).toMatch(/tasks_series_occurrence_idx[\s\S]*WHERE[\s\S]*series_id/i);
  });
});
