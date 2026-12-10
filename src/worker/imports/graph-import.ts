import { nextSortKey } from "../../shared/lists";
import type { ImportCounts } from "../../shared/imports";
import type { GraphClient } from "./graph";
import {
  isGraphListIncluded,
  mapGraphList,
  mapGraphTask,
  type GraphTodoList,
  type GraphTodoTask,
} from "./mapping";
import type {
  ImportJobRecord,
  ImportProcessor,
  TickOutcome,
} from "./processor";

type GraphPage<T> = {
  value: T[];
  "@odata.nextLink"?: string;
};

type ImportCursor = {
  listsStarted?: boolean;
  pendingLists?: GraphTodoList[];
  listNextLink?: string | null;
  currentList?: GraphTodoList;
  currentListLocalId?: string;
  taskNextLink?: string | null;
  sharedLists?: number;
  skippedByReason?: Record<string, number>;
  errors?: Array<{ entity: string; graphId: string; message: string }>;
};

type TaskImportResult = {
  imported: boolean;
  steps: number;
  links: number;
  recurrence: boolean;
  truncated: boolean;
  failed: boolean;
  skippedReasons: Record<string, number>;
  error?: string;
};

const GRAPH_LISTS_URL =
  "/me/todo/lists?$select=id,displayName,isOwner,isShared,wellknownListName&$top=10";
const MAX_RECORDED_ERRORS = 5;
const TASK_SELECT =
  "id,title,body,importance,status,dueDateTime,startDateTime,reminderDateTime,completedDateTime,createdDateTime,lastModifiedDateTime,recurrence,checklistItems,linkedResources";

function parseCursor(value: string | null): ImportCursor {
  if (!value) {
    return {};
  }

  try {
    return JSON.parse(value) as ImportCursor;
  } catch {
    return {};
  }
}

type ImportState = {
  phase: string;
  cursor: string | null;
  counts: ImportCounts;
};

function mapFailure(
  result: Awaited<ReturnType<GraphClient["get"]>>,
  state: ImportState,
): TickOutcome | null {
  if (result.status === "unauthorized") {
    return { status: "token_expired", ...state };
  }

  if (result.status === "throttled") {
    return {
      status: "paused",
      reason: "throttled",
      retryAfterSeconds: result.retryAfterSeconds,
      ...state,
    };
  }

  if (result.status === "error") {
    return {
      status: "failed",
      ...state,
      error: result.message,
    };
  }

  return null;
}

async function graphId(
  db: D1Database,
  userId: string,
  entityType: string,
  sourceId: string,
): Promise<{ localId: string | null; tombstoned: boolean }> {
  const [map, tombstone] = await Promise.all([
    db
      .prepare(
        "SELECT local_id FROM graph_import_map WHERE user_id = ? AND entity_type = ? AND graph_id = ?",
      )
      .bind(userId, entityType, sourceId)
      .first<{ local_id: string }>(),
    db
      .prepare(
        "SELECT 1 AS found FROM graph_tombstones WHERE user_id = ? AND entity_type = ? AND graph_id = ?",
      )
      .bind(userId, entityType, sourceId)
      .first<{ found: number }>(),
  ]);

  return { localId: map?.local_id ?? null, tombstoned: Boolean(tombstone) };
}

async function importList(
  db: D1Database,
  job: ImportJobRecord,
  list: GraphTodoList,
): Promise<{ localId: string; created: boolean; truncated: boolean }> {
  if (!list.id) {
    throw new Error("Graph list is missing its id");
  }

  const existing = await graphId(db, job.userId, "list", list.id);
  const mapped = mapGraphList(list);

  if (existing.localId) {
    return { localId: existing.localId, created: false, truncated: mapped.truncated };
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const settings = await db
    .prepare("SELECT default_list_id FROM user_settings WHERE user_id = ?")
    .bind(job.userId)
    .first<{ default_list_id: string | null }>();
  const last = await db
    .prepare(
      `SELECT l.sort_key FROM lists l JOIN list_members m ON m.list_id = l.id
       WHERE m.user_id = ? ORDER BY l.sort_key DESC LIMIT 1`,
    )
    .bind(job.userId)
    .first<{ sort_key: string }>();
  const defaultIsImported = settings?.default_list_id
    ? Boolean(
        await db
          .prepare(
            "SELECT 1 AS found FROM graph_import_map WHERE user_id = ? AND entity_type = 'list' AND local_id = ?",
          )
          .bind(job.userId, settings.default_list_id)
          .first<{ found: number }>(),
      )
    : false;
  const makeDefault =
    !mapped.importedFromShared &&
    (!settings?.default_list_id || (mapped.defaultHint && defaultIsImported));
  const sortKey = nextSortKey(last?.sort_key ?? null);
  const statements: D1PreparedStatement[] = [];

  if (makeDefault) {
    statements.push(
      db
        .prepare("UPDATE lists SET is_default = 0 WHERE owner_user_id = ? AND is_default = 1")
        .bind(job.userId),
    );
  }

  statements.push(
    db
      .prepare(
        `INSERT INTO lists
           (id, owner_user_id, name, sort_key, is_default, imported_from_shared,
            version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      )
      .bind(
        id,
        job.userId,
        mapped.name,
        sortKey,
        makeDefault ? 1 : 0,
        mapped.importedFromShared ? 1 : 0,
        now,
        now,
      ),
    db
      .prepare("INSERT INTO list_members (list_id, user_id, role) VALUES (?, ?, 'owner')")
      .bind(id, job.userId),
    db
      .prepare(
        "INSERT INTO graph_import_map (user_id, entity_type, graph_id, local_id, imported_at) VALUES (?, 'list', ?, ?, ?)",
      )
      .bind(job.userId, list.id, id, now),
  );

  if (makeDefault) {
    statements.push(
      db
        .prepare(
          `INSERT INTO user_settings (user_id, default_list_id, updated_at)
           VALUES (?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET default_list_id = excluded.default_list_id, updated_at = excluded.updated_at`,
        )
        .bind(job.userId, id, now),
    );
  }

  await db.batch(statements);

  return { localId: id, created: true, truncated: mapped.truncated };
}

async function importTask(
  db: D1Database,
  job: ImportJobRecord,
  listLocalId: string,
  task: GraphTodoTask,
): Promise<TaskImportResult> {
  const skippedReasons: Record<string, number> = {};
  const skip = (reason: string) => {
    skippedReasons[reason] = (skippedReasons[reason] ?? 0) + 1;
  };

  if (!task.id) {
    return {
      imported: false,
      steps: 0,
      links: 0,
      recurrence: false,
      truncated: false,
      failed: true,
      skippedReasons,
      error: "Graph task is missing its id",
    };
  }

  const existing = await graphId(db, job.userId, "task", task.id);

  if (existing.tombstoned || existing.localId) {
    skip(existing.tombstoned ? "tombstoned_task" : "mapped_task");

    return {
      imported: false,
      steps: 0,
      links: 0,
      recurrence: false,
      truncated: false,
      failed: false,
      skippedReasons,
    };
  }

  const mapped = mapGraphTask(task);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const last = await db
    .prepare("SELECT sort_key FROM tasks WHERE list_id = ? ORDER BY sort_key DESC LIMIT 1")
    .bind(listLocalId)
    .first<{ sort_key: string }>();
  const sortKey = nextSortKey(last?.sort_key ?? null);
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO tasks
           (id, list_id, title, notes, due_at, due_time_zone, start_at, reminder_at,
            importance, completed_at, completed_by, recurrence_raw, recurrence_rule,
            recurrence_time_zone, recurrence_import_status, series_id, occurrence_due_at,
            sort_key, version, created_by, created_at, updated_at, graph_task_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, NULL, NULL, ?, 1, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        listLocalId,
        mapped.title,
        mapped.notes,
        mapped.dueAt,
        mapped.dueTimeZone,
        mapped.startAt,
        mapped.reminderAt,
        mapped.importance,
        mapped.completedAt,
        mapped.completedAt ? job.userId : null,
        mapped.recurrenceRaw,
        mapped.dueTimeZone,
        mapped.recurrenceStatus,
        sortKey,
        job.userId,
        mapped.createdAt ?? now,
        mapped.updatedAt ?? now,
        task.id,
      ),
    db
      .prepare(
        "INSERT INTO graph_import_map (user_id, entity_type, graph_id, local_id, imported_at) VALUES (?, 'task', ?, ?, ?)",
      )
      .bind(job.userId, task.id, id, now),
  ];
  let stepCount = 0;
  let linkCount = 0;
  let stepSort = null as string | null;

  for (const step of mapped.steps) {
    const prior = await graphId(db, job.userId, "step", step.graphId);

    if (prior.tombstoned || prior.localId) {
      skip(prior.tombstoned ? "tombstoned_step" : "mapped_step");
      continue;
    }

    const stepId = crypto.randomUUID();
    stepSort = nextSortKey(stepSort);
    statements.push(
      db
        .prepare(
          "INSERT INTO task_steps (id, task_id, title, is_completed, sort_key, version, created_at, updated_at, graph_checklist_item_id) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)",
        )
        .bind(stepId, id, step.title, step.isCompleted ? 1 : 0, stepSort, now, now, step.graphId),
      db
        .prepare(
          "INSERT INTO graph_import_map (user_id, entity_type, graph_id, local_id, imported_at) VALUES (?, 'step', ?, ?, ?)",
        )
        .bind(job.userId, step.graphId, stepId, now),
    );
    stepCount += 1;
  }

  for (const link of mapped.linkedResources) {
    const prior = await graphId(db, job.userId, "linked_resource", link.graphId);

    if (prior.tombstoned || prior.localId) {
      skip(prior.tombstoned ? "tombstoned_linked_resource" : "mapped_linked_resource");
      continue;
    }

    if (!link.url) {
      skip("invalid_linked_resource");
      continue;
    }

    const linkId = crypto.randomUUID();
    statements.push(
      db
        .prepare(
          "INSERT INTO task_linked_resources (id, task_id, application_name, display_name, url, graph_linked_resource_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(
          linkId,
          id,
          link.applicationName,
          link.displayName,
          link.url,
          link.graphId,
          now,
        ),
      db
        .prepare(
          "INSERT INTO graph_import_map (user_id, entity_type, graph_id, local_id, imported_at) VALUES (?, 'linked_resource', ?, ?, ?)",
        )
        .bind(job.userId, link.graphId, linkId, now),
    );
    linkCount += 1;
  }

  try {
    await db.batch(statements);
  } catch (error) {
    return {
      imported: false,
      steps: 0,
      links: 0,
      recurrence: false,
      truncated: false,
      failed: true,
      skippedReasons,
      error: error instanceof Error ? error.message : "Task import failed",
    };
  }

  return {
    imported: true,
    steps: stepCount,
    links: linkCount,
    recurrence: Boolean(mapped.recurrenceRaw),
    truncated: mapped.truncatedTitle || mapped.truncatedNotes,
    failed: false,
    skippedReasons,
  };
}

export function createGraphImportProcessor(): ImportProcessor {
  return async ({ db, job, graph, graphToken, cursor: cursorValue }) => {
    const cursor = parseCursor(cursorValue);
    const counts: ImportCounts = {
      lists: 0,
      tasks: 0,
      steps: 0,
      linkedResources: 0,
      attachments: 0,
      recurrences: 0,
      skipped: 0,
      truncated: 0,
      failed: 0,
      ...job.counts,
    };
    let pendingLists = cursor.pendingLists ?? [];
    let listNextLink = cursor.listNextLink ?? null;
    let listsStarted = cursor.listsStarted ?? false;
    let currentList = cursor.currentList ?? null;
    let currentListLocalId = cursor.currentListLocalId ?? null;
    let taskNextLink = cursor.taskNextLink ?? null;
    let processedTasks = 0;
    let sharedLists = cursor.sharedLists ?? 0;
    const skippedByReason = cursor.skippedByReason ?? {};
    const errors = cursor.errors ?? [];

    const snapshot = (): ImportState => ({
      phase: currentList ? "tasks" : "lists",
      cursor: JSON.stringify({
        listsStarted,
        pendingLists,
        listNextLink,
        currentList,
        currentListLocalId,
        taskNextLink,
        sharedLists,
        skippedByReason,
        errors,
      }),
      counts,
    });

    const saveRunning = (): TickOutcome => ({
      status: "running",
      ...snapshot(),
    });

    const recordSkips = (reasons: Record<string, number>): void => {
      for (const [reason, count] of Object.entries(reasons)) {
        counts.skipped = (counts.skipped ?? 0) + count;
        skippedByReason[reason] = (skippedByReason[reason] ?? 0) + count;
      }
    };

    const recordError = (entity: string, graphId: string, message: string): void => {
      counts.failed = (counts.failed ?? 0) + 1;

      if (errors.length < MAX_RECORDED_ERRORS) {
        errors.push({ entity, graphId, message });
      }
    };

    const complete = (): TickOutcome => {
      const warnings: string[] = [];

      if (sharedLists > 0) {
        warnings.push("Shared lists were imported as copies");
      }

      if ((counts.failed ?? 0) > 0) {
        warnings.push(`${counts.failed} item(s) could not be imported`);
      }

      return {
        status: "completed",
        phase: "completed",
        cursor: null,
        counts,
        summary: {
          ...counts,
          sharedCopies: sharedLists,
          skippedByReason,
          errors,
          warnings,
        },
      };
    };

    while (processedTasks < 50) {
      if (!currentList) {
        if (!pendingLists.length) {
          if (!listsStarted) {
            const response = await graph.get<GraphPage<GraphTodoList>>(
              graphToken,
              GRAPH_LISTS_URL,
            );
            const failure = mapFailure(response, snapshot());

            if (failure) {
              return failure;
            }

            if (response.status !== "ok") {
              return saveRunning();
            }

            listsStarted = true;
            pendingLists = response.data.value;
            listNextLink = response.data["@odata.nextLink"] ?? null;
          } else if (listNextLink) {
            const response = await graph.get<GraphPage<GraphTodoList>>(
              graphToken,
              listNextLink,
            );
            const failure = mapFailure(response, snapshot());

            if (failure) {
              return failure;
            }

            if (response.status !== "ok") {
              return saveRunning();
            }

            pendingLists = response.data.value;
            listNextLink = response.data["@odata.nextLink"] ?? null;
          } else {
            return complete();
          }
        }

        const nextList = pendingLists.shift();

        if (!nextList) {
          continue;
        }

        if (!nextList.id) {
          recordError("list", "unknown", "Graph list is missing its id");
          continue;
        }

        if (!isGraphListIncluded(nextList, job.includeShared)) {
          recordSkips({ shared_list: 1 });
          continue;
        }

        const tombstone = await graphId(db, job.userId, "list", nextList.id);

        if (tombstone.tombstoned) {
          recordSkips({ tombstoned_list: 1 });
          continue;
        }

        try {
          const imported = await importList(db, job, nextList);

          currentList = nextList;
          currentListLocalId = imported.localId;
          taskNextLink = null;

          if (imported.created) {
            counts.lists = (counts.lists ?? 0) + 1;

            if (nextList.isShared || nextList.isOwner === false) {
              sharedLists += 1;
            }

            if (imported.truncated) {
              counts.truncated = (counts.truncated ?? 0) + 1;
            }
          }
        } catch (error) {
          recordError(
            "list",
            nextList.id,
            error instanceof Error ? error.message : "List import failed",
          );
          currentList = null;
          currentListLocalId = null;
        }

        continue;
      }

      const taskUrl =
        taskNextLink ??
        `/me/todo/lists/${encodeURIComponent(currentList.id)}/tasks?$select=${TASK_SELECT}&$expand=checklistItems,linkedResources&$top=50`;
      const response = await graph.get<GraphPage<GraphTodoTask>>(graphToken, taskUrl);
      const failure = mapFailure(response, snapshot());

      if (failure) {
        return failure;
      }

      if (response.status !== "ok") {
        return saveRunning();
      }

      // A Graph page is capped at $top=50, so the whole page is consumed in one
      // tick. Splitting a page would need a persisted offset; without one the
      // remaining tasks on the page would be lost when the next link is saved.
      for (const task of response.data.value) {
        const imported = await importTask(db, job, currentListLocalId ?? "", task);
        processedTasks += 1;
        recordSkips(imported.skippedReasons);

        if (imported.failed) {
          recordError(
            "task",
            task.id ?? "unknown",
            imported.error ?? "Task import failed",
          );
          continue;
        }

        if (!imported.imported) {
          continue;
        }

        counts.tasks = (counts.tasks ?? 0) + 1;
        counts.steps = (counts.steps ?? 0) + imported.steps;
        counts.linkedResources =
          (counts.linkedResources ?? 0) + imported.links;
        counts.recurrences = (counts.recurrences ?? 0) + (imported.recurrence ? 1 : 0);
        counts.truncated = (counts.truncated ?? 0) + (imported.truncated ? 1 : 0);
      }

      taskNextLink = response.data["@odata.nextLink"] ?? null;

      if (taskNextLink) {
        return saveRunning();
      }

      currentList = null;
      currentListLocalId = null;

      if (!pendingLists.length && !listNextLink) {
        return complete();
      }
    }

    return saveRunning();
  };
}
