import type { TombstoneEntityType } from "../../shared/imports";

type SourceRow = {
  entity_type: TombstoneEntityType;
  graph_id: string;
};

async function writeTombstones(
  db: D1Database,
  userId: string,
  rows: SourceRow[],
): Promise<void> {
  if (!rows.length) {
    return;
  }

  const now = new Date().toISOString();
  const statements = rows.map((row) =>
    db
      .prepare(
        `INSERT INTO graph_tombstones (user_id, entity_type, graph_id, deleted_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id, entity_type, graph_id) DO UPDATE SET deleted_at = excluded.deleted_at`,
      )
      .bind(userId, row.entity_type, row.graph_id, now),
  );

  await db.batch(statements);
}

async function removeMaps(
  db: D1Database,
  userId: string,
  predicate: string,
  ...params: string[]
): Promise<void> {
  await db
    .prepare(
      `DELETE FROM graph_import_map
       WHERE user_id = ? AND (${predicate})`,
    )
    .bind(userId, ...params)
    .run();
}

/**
 * The parent tombstone covers every child per FR-IM-06, so the list-level
 * tombstone is enough to stop a re-import. Child maps are removed with the
 * local rows; keeping them would make "reset import history" resurrect rows
 * whose parent was never recreated.
 */
export async function tombstoneImportedList(
  db: D1Database,
  userId: string,
  listId: string,
): Promise<void> {
  const listMap = await db
    .prepare(
      "SELECT graph_id FROM graph_import_map WHERE user_id = ? AND entity_type = 'list' AND local_id = ?",
    )
    .bind(userId, listId)
    .first<{ graph_id: string }>();

  if (!listMap) {
    return;
  }

  const children = await db
    .prepare(
      `SELECT entity_type, graph_id FROM graph_import_map
       WHERE user_id = ? AND local_id IN (
         SELECT id FROM tasks WHERE list_id = ?
         UNION ALL SELECT s.id FROM task_steps s JOIN tasks t ON t.id = s.task_id WHERE t.list_id = ?
         UNION ALL SELECT l.id FROM task_linked_resources l JOIN tasks t ON t.id = l.task_id WHERE t.list_id = ?
         UNION ALL SELECT a.id FROM attachments a JOIN tasks t ON t.id = a.task_id WHERE t.list_id = ?
       )`,
    )
    .bind(userId, listId, listId, listId, listId)
    .all<SourceRow>();

  await writeTombstones(db, userId, [
    { entity_type: "list", graph_id: listMap.graph_id },
    ...(children.results ?? []),
  ]);

  await removeMaps(
    db,
    userId,
    `(entity_type = 'list' AND local_id = ?)
     OR (entity_type = 'task' AND local_id IN (SELECT id FROM tasks WHERE list_id = ?))
     OR (entity_type = 'step' AND local_id IN (
       SELECT s.id FROM task_steps s JOIN tasks t ON t.id = s.task_id WHERE t.list_id = ?
     ))
     OR (entity_type = 'linked_resource' AND local_id IN (
       SELECT l.id FROM task_linked_resources l JOIN tasks t ON t.id = l.task_id WHERE t.list_id = ?
     ))
     OR (entity_type = 'attachment' AND local_id IN (
       SELECT a.id FROM attachments a JOIN tasks t ON t.id = a.task_id WHERE t.list_id = ?
     ))`,
    listId,
    listId,
    listId,
    listId,
    listId,
  );
}

export async function tombstoneImportedEntity(
  db: D1Database,
  userId: string,
  entityType: TombstoneEntityType,
  localId: string,
): Promise<void> {
  const row = await db
    .prepare(
      "SELECT graph_id FROM graph_import_map WHERE user_id = ? AND entity_type = ? AND local_id = ?",
    )
    .bind(userId, entityType, localId)
    .first<{ graph_id: string }>();

  if (!row) {
    return;
  }

  await writeTombstones(db, userId, [
    { entity_type: entityType, graph_id: row.graph_id },
  ]);
  await removeMaps(
    db,
    userId,
    "entity_type = ? AND local_id = ?",
    entityType,
    localId,
  );
}

export async function tombstoneImportedTask(
  db: D1Database,
  userId: string,
  taskId: string,
  seriesId: string | null,
): Promise<void> {
  const scope = seriesId
    ? "t.series_id = ?"
    : "t.id = ?";
  const scopeParam = seriesId ?? taskId;
  const maps = await db
    .prepare(
      `SELECT m.entity_type, m.graph_id FROM graph_import_map m
       JOIN tasks t ON t.id = m.local_id
       WHERE m.user_id = ? AND ${scope}`,
    )
    .bind(userId, scopeParam)
    .all<SourceRow>();
  const children = await db
    .prepare(
      `SELECT m.entity_type, m.graph_id FROM graph_import_map m
       WHERE m.user_id = ? AND m.local_id IN (
         SELECT s.id FROM task_steps s JOIN tasks t ON t.id = s.task_id WHERE ${scope}
         UNION ALL
         SELECT l.id FROM task_linked_resources l JOIN tasks t ON t.id = l.task_id WHERE ${scope}
         UNION ALL
         SELECT a.id FROM attachments a JOIN tasks t ON t.id = a.task_id WHERE ${scope}
       )`,
    )
    .bind(userId, scopeParam, scopeParam, scopeParam)
    .all<SourceRow>();
  const rows = [...(maps.results ?? []), ...(children.results ?? [])];

  await writeTombstones(db, userId, rows);

  await removeMaps(
    db,
    userId,
    `(entity_type = 'task' AND local_id IN (
       SELECT id FROM tasks WHERE ${seriesId ? "series_id = ?" : "id = ?"}
     ))
     OR (entity_type = 'step' AND local_id IN (
       SELECT s.id FROM task_steps s JOIN tasks t ON t.id = s.task_id
       WHERE ${seriesId ? "t.series_id = ?" : "t.id = ?"}
     ))
     OR (entity_type = 'linked_resource' AND local_id IN (
       SELECT l.id FROM task_linked_resources l JOIN tasks t ON t.id = l.task_id
       WHERE ${seriesId ? "t.series_id = ?" : "t.id = ?"}
     ))
     OR (entity_type = 'attachment' AND local_id IN (
       SELECT a.id FROM attachments a JOIN tasks t ON t.id = a.task_id
       WHERE ${seriesId ? "t.series_id = ?" : "t.id = ?"}
     ))`,
    scopeParam,
    scopeParam,
    scopeParam,
    scopeParam,
  );
}
