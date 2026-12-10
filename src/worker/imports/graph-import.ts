import {
  attachmentContentType,
  isAttachmentCountAllowed,
  isAttachmentSizeAllowed,
  sanitizeFileName,
} from "../../shared/attachments";
import { MAX_ATTACHMENT_BYTES } from "../../shared/constants";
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
  attachments: number;
  recurrence: boolean;
  recurrenceUnsupported: boolean;
  truncated: boolean;
  failed: boolean;
  skippedReasons: Record<string, number>;
  errors: Array<{ graphId: string; message: string }>;
  tokenExpired?: boolean;
  pauseSeconds?: number;
  error?: string;
};

type AttachmentImportResult = {
  attachments: number;
  skippedReasons: Record<string, number>;
  errors: Array<{ graphId: string; message: string }>;
  tokenExpired?: boolean;
  pauseSeconds?: number;
};

const GRAPH_LISTS_URL =
  "/me/todo/lists?$select=id,displayName,isOwner,isShared,wellknownListName&$top=10";
const MAX_RECORDED_ERRORS = 5;
const TASK_SELECT =
  "id,title,body,importance,status,dueDateTime,startDateTime,reminderDateTime,completedDateTime,createdDateTime,lastModifiedDateTime,recurrence";
const TASK_EXPAND = "checklistItems,linkedResources,attachments";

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

async function storeAttachment(
  bucket: R2Bucket,
  key: string,
  body: ReadableStream,
  expectedBytes: number | null,
  contentType: string,
): Promise<void> {
  // R2 requires a stream with a known length. Graph normally supplies
  // content-length; metadata size is the fallback. Without either, buffer the
  // bounded body rather than storing an unbounded object.
  if (expectedBytes !== null && expectedBytes >= 0) {
    const fixed = new FixedLengthStream(expectedBytes);
    const piping = body.pipeTo(fixed.writable).catch(() => undefined);

    try {
      await bucket.put(key, fixed.readable, { httpMetadata: { contentType } });
    } finally {
      await piping;
    }

    return;
  }

  const bytes = await new Response(body).arrayBuffer();

  if (bytes.byteLength > MAX_ATTACHMENT_BYTES) {
    throw new Error("attachment_too_large");
  }

  await bucket.put(key, bytes, { httpMetadata: { contentType } });
}

async function insertAttachmentRow(
  db: D1Database,
  job: ImportJobRecord,
  taskLocalId: string,
  graphId: string,
  fileName: string,
  contentType: string,
  sizeBytes: number,
  importStatus: "ready" | "skipped_too_large" | "skipped_error",
  r2Key: string,
): Promise<boolean> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  try {
    await db.batch([
      db
        .prepare(
          `INSERT INTO attachments
             (id, task_id, uploaded_by, r2_key, file_name, content_type, size_bytes,
              import_status, graph_attachment_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          id,
          taskLocalId,
          job.userId,
          r2Key,
          fileName,
          contentType,
          Math.min(sizeBytes, MAX_ATTACHMENT_BYTES),
          importStatus,
          graphId,
          now,
        ),
      db
        .prepare(
          "INSERT INTO graph_import_map (user_id, entity_type, graph_id, local_id, imported_at) VALUES (?, 'attachment', ?, ?, ?)",
        )
        .bind(job.userId, graphId, id, now),
    ]);

    return true;
  } catch {
    return false;
  }
}

async function importTaskAttachments(
  db: D1Database,
  bucket: R2Bucket | undefined,
  graph: GraphClient,
  graphToken: string,
  job: ImportJobRecord,
  listGraphId: string,
  taskGraphId: string,
  taskLocalId: string,
  attachments: Array<{
    graphId: string;
    fileName: string;
    contentType: string;
    sizeBytes: number;
  }>,
): Promise<AttachmentImportResult> {
  const result: AttachmentImportResult = {
    attachments: 0,
    skippedReasons: {},
    errors: [],
  };
  const skip = (reason: string) => {
    result.skippedReasons[reason] = (result.skippedReasons[reason] ?? 0) + 1;
  };
  const countRow = await db
    .prepare("SELECT COUNT(*) AS total FROM attachments WHERE task_id = ?")
    .bind(taskLocalId)
    .first<{ total: number }>();
  let count = countRow?.total ?? 0;

  for (const attachment of attachments) {
    const prior = await graphId(db, job.userId, "attachment", attachment.graphId);

    if (prior.tombstoned || prior.localId) {
      skip(prior.tombstoned ? "tombstoned_attachment" : "mapped_attachment");
      continue;
    }

    if (!isAttachmentCountAllowed(count)) {
      skip("attachment_limit");
      continue;
    }

    const fileName = sanitizeFileName(attachment.fileName);
    const contentType = attachmentContentType(attachment.contentType);
    const size = attachment.sizeBytes;

    if (!isAttachmentSizeAllowed(size)) {
      if (
        await insertAttachmentRow(
          db,
          job,
          taskLocalId,
          attachment.graphId,
          fileName,
          contentType,
          size,
          "skipped_too_large",
          `import-skipped/${crypto.randomUUID()}`,
        )
      ) {
        count += 1;
        skip("attachment_too_large");
      } else {
        result.errors.push({
          graphId: attachment.graphId,
          message: "Attachment metadata could not be saved",
        });
      }
      continue;
    }

    if (!bucket || !graph.getBinary) {
      result.errors.push({
        graphId: attachment.graphId,
        message: "Attachment storage is not configured",
      });
      continue;
    }

    const binary = await graph.getBinary(
      graphToken,
      `/me/todo/lists/${encodeURIComponent(listGraphId)}/tasks/${encodeURIComponent(
        taskGraphId,
      )}/attachments/${encodeURIComponent(attachment.graphId)}/$value`,
    );

    if (binary.status === "unauthorized") {
      result.tokenExpired = true;
      return result;
    }

    if (binary.status === "throttled") {
      result.pauseSeconds = binary.retryAfterSeconds;
      return result;
    }

    if (binary.status === "error") {
      if (
        await insertAttachmentRow(
          db,
          job,
          taskLocalId,
          attachment.graphId,
          fileName,
          contentType,
          size,
          "skipped_error",
          `import-skipped/${crypto.randomUUID()}`,
        )
      ) {
        count += 1;
        skip("attachment_error");
      }
      result.errors.push({ graphId: attachment.graphId, message: binary.message });
      continue;
    }

    const actualSize = binary.contentLength ?? size;

    if (!isAttachmentSizeAllowed(actualSize)) {
      await binary.body.cancel().catch(() => undefined);
      if (
        await insertAttachmentRow(
          db,
          job,
          taskLocalId,
          attachment.graphId,
          fileName,
          contentType,
          actualSize,
          "skipped_too_large",
          `import-skipped/${crypto.randomUUID()}`,
        )
      ) {
        count += 1;
        skip("attachment_too_large");
      }
      continue;
    }

    const r2Key = `attachments/${crypto.randomUUID()}`;

    try {
      await storeAttachment(
        bucket,
        r2Key,
        binary.body,
        binary.contentLength ?? (size > 0 ? size : null),
        contentType,
      );
    } catch (error) {
      const tooLarge = error instanceof Error && error.message === "attachment_too_large";

      if (
        await insertAttachmentRow(
          db,
          job,
          taskLocalId,
          attachment.graphId,
          fileName,
          contentType,
          actualSize,
          tooLarge ? "skipped_too_large" : "skipped_error",
          `import-skipped/${crypto.randomUUID()}`,
        )
      ) {
        count += 1;
        skip(tooLarge ? "attachment_too_large" : "attachment_error");
      }

      if (!tooLarge) {
        result.errors.push({
          graphId: attachment.graphId,
          message: "Attachment download failed",
        });
      }

      continue;
    }

    if (
      !(await insertAttachmentRow(
        db,
        job,
        taskLocalId,
        attachment.graphId,
        fileName,
        contentType,
        actualSize,
        "ready",
        r2Key,
      ))
    ) {
      await bucket.delete(r2Key).catch(() => undefined);
      result.errors.push({
        graphId: attachment.graphId,
        message: "Attachment metadata could not be saved",
      });
      continue;
    }

    count += 1;
    result.attachments += 1;
  }

  return result;
}

async function importTask(
  db: D1Database,
  bucket: R2Bucket | undefined,
  graph: GraphClient,
  graphToken: string,
  job: ImportJobRecord,
  listGraphId: string,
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
      attachments: 0,
      recurrence: false,
      recurrenceUnsupported: false,
      truncated: false,
      failed: true,
      skippedReasons,
      errors: [],
      error: "Graph task is missing its id",
    };
  }

  const existing = await graphId(db, job.userId, "task", task.id);

  if (existing.tombstoned) {
    skip("tombstoned_task");

    return {
      imported: false,
      steps: 0,
      links: 0,
      attachments: 0,
      recurrence: false,
      recurrenceUnsupported: false,
      truncated: false,
      failed: false,
      skippedReasons,
      errors: [],
    };
  }

  const mapped = mapGraphTask(task);

  // A previously imported task can still gain attachments that were missing
  // when an earlier tick was interrupted before the binary download finished.
  if (existing.localId) {
    skip("mapped_task");
    const attachmentImport = await importTaskAttachments(
      db,
      bucket,
      graph,
      graphToken,
      job,
      listGraphId,
      task.id,
      existing.localId,
      mapped.attachments,
    );

    return {
      imported: false,
      steps: 0,
      links: 0,
      attachments: attachmentImport.attachments,
      recurrence: false,
      recurrenceUnsupported: false,
      truncated: false,
      failed: false,
      skippedReasons: { ...skippedReasons, ...attachmentImport.skippedReasons },
      errors: attachmentImport.errors,
      tokenExpired: attachmentImport.tokenExpired,
      pauseSeconds: attachmentImport.pauseSeconds,
    };
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const last = await db
    .prepare("SELECT sort_key FROM tasks WHERE list_id = ? ORDER BY sort_key DESC LIMIT 1")
    .bind(listLocalId)
    .first<{ sort_key: string }>();
  const sortKey = nextSortKey(last?.sort_key ?? null);
  const recurrenceSeriesId = mapped.recurrenceStatus === "ok" ? id : null;
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO tasks
           (id, list_id, title, notes, due_at, due_time_zone, start_at, reminder_at,
            importance, completed_at, completed_by, recurrence_raw, recurrence_rule,
            recurrence_time_zone, recurrence_import_status, series_id, occurrence_due_at,
            sort_key, version, created_by, created_at, updated_at, graph_task_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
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
        mapped.recurrenceRule,
        mapped.recurrenceTimeZone,
        mapped.recurrenceStatus,
        recurrenceSeriesId,
        recurrenceSeriesId ? mapped.dueAt : null,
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
      attachments: 0,
      recurrence: false,
      recurrenceUnsupported: false,
      truncated: false,
      failed: true,
      skippedReasons,
      errors: [],
      error: error instanceof Error ? error.message : "Task import failed",
    };
  }

  const attachmentImport = await importTaskAttachments(
    db,
    bucket,
    graph,
    graphToken,
    job,
    listGraphId,
    task.id,
    id,
    mapped.attachments,
  );

  return {
    imported: true,
    steps: stepCount,
    links: linkCount,
    attachments: attachmentImport.attachments,
    recurrence: Boolean(mapped.recurrenceRaw),
    recurrenceUnsupported: mapped.recurrenceStatus === "unsupported",
    truncated: mapped.truncatedTitle || mapped.truncatedNotes,
    failed: false,
    skippedReasons: { ...skippedReasons, ...attachmentImport.skippedReasons },
    errors: attachmentImport.errors,
    tokenExpired: attachmentImport.tokenExpired,
    pauseSeconds: attachmentImport.pauseSeconds,
  };
}

export function createGraphImportProcessor(): ImportProcessor {
  return async ({ db, job, graph, graphToken, cursor: cursorValue, bucket }) => {
    const cursor = parseCursor(cursorValue);
    const counts: ImportCounts = {
      lists: 0,
      tasks: 0,
      steps: 0,
      linkedResources: 0,
      attachments: 0,
      recurrenceUnsupported: 0,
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
        `/me/todo/lists/${encodeURIComponent(currentList.id)}/tasks?$select=${TASK_SELECT}&$expand=${TASK_EXPAND}&$top=50`;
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
        const imported = await importTask(
          db,
          bucket,
          graph,
          graphToken,
          job,
          currentList.id,
          currentListLocalId ?? "",
          task,
        );
        processedTasks += 1;
        recordSkips(imported.skippedReasons);

        for (const attachmentError of imported.errors) {
          recordError("attachment", attachmentError.graphId, attachmentError.message);
        }

        if (imported.failed) {
          recordError(
            "task",
            task.id ?? "unknown",
            imported.error ?? "Task import failed",
          );
        } else if (imported.imported) {
          counts.tasks = (counts.tasks ?? 0) + 1;
          counts.steps = (counts.steps ?? 0) + imported.steps;
          counts.linkedResources =
            (counts.linkedResources ?? 0) + imported.links;
          counts.attachments = (counts.attachments ?? 0) + imported.attachments;
          counts.recurrences = (counts.recurrences ?? 0) + (imported.recurrence ? 1 : 0);
          counts.recurrenceUnsupported =
            (counts.recurrenceUnsupported ?? 0) +
            (imported.recurrenceUnsupported ? 1 : 0);
          counts.truncated = (counts.truncated ?? 0) + (imported.truncated ? 1 : 0);
        }

        if (imported.tokenExpired) {
          return { status: "token_expired", ...snapshot() };
        }

        if (imported.pauseSeconds) {
          return {
            status: "paused",
            reason: "throttled",
            retryAfterSeconds: imported.pauseSeconds,
            ...snapshot(),
          };
        }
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
