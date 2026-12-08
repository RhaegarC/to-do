import { buildSnippet, escapeLike } from "../../shared/search";
import type { ListRole } from "../lists/service";

export type SearchState = "open" | "completed" | "all";

export type SearchInput = {
  q: string;
  state: SearchState;
  limit: number;
  cursor?: string | null;
};

export type SearchResult = {
  id: string;
  listId: string;
  listName: string;
  listRole: ListRole;
  title: string;
  snippet: string;
  completedAt: string | null;
  dueAt: string | null;
  importance: "low" | "normal" | "high";
  updatedAt: string;
};

export type SearchResponse = {
  ok: true;
  results: SearchResult[];
  nextCursor: string | null;
};

type SearchRow = {
  id: string;
  list_id: string;
  list_name: string;
  role: string;
  title: string;
  notes: string;
  completed_at: string | null;
  due_at: string | null;
  importance: string;
  updated_at: string;
};

type Cursor = {
  rank: number;
  updatedAt: string;
  id: string;
};

function role(value: string): ListRole {
  if (value === "owner" || value === "editor" || value === "viewer") {
    return value;
  }

  throw new Error("invalid_list_role");
}

function importance(value: string): "low" | "normal" | "high" {
  if (value === "low" || value === "normal" || value === "high") {
    return value;
  }

  throw new Error("invalid_task_importance");
}

function encodeCursor(row: SearchRow): string {
  const rank = row.completed_at === null ? 0 : 1;
  return btoa(`${rank}|${row.updated_at}|${row.id}`);
}

function decodeCursor(cursor: string): Cursor | null {
  try {
    const [rankValue, updatedAt, id] = atob(cursor).split("|");
    const rank = Number(rankValue);

    if ((rank !== 0 && rank !== 1) || !updatedAt || !id) {
      return null;
    }

    return { rank, updatedAt, id };
  } catch {
    return null;
  }
}

const RANK_SQL = "CASE WHEN t.completed_at IS NULL THEN 0 ELSE 1 END";

export async function searchTasks(
  db: D1Database,
  userId: string,
  input: SearchInput,
): Promise<SearchResponse | { ok: false; reason: "invalid_cursor" }> {
  const limit = Math.min(Math.max(input.limit, 1), 100);
  const pattern = `%${escapeLike(input.q)}%`;
  const conditions = [
    "m.user_id = ?",
    "(t.title LIKE ? ESCAPE '\\' OR t.notes LIKE ? ESCAPE '\\')",
  ];
  const bindings: (string | number)[] = [userId, pattern, pattern];

  if (input.state === "open") {
    conditions.push("t.completed_at IS NULL");
  } else if (input.state === "completed") {
    conditions.push("t.completed_at IS NOT NULL");
  }

  if (input.cursor) {
    const cursor = decodeCursor(input.cursor);

    if (!cursor) {
      return { ok: false, reason: "invalid_cursor" };
    }

    conditions.push(
      `(${RANK_SQL} > ? OR (${RANK_SQL} = ? AND (t.updated_at < ? OR (t.updated_at = ? AND t.id < ?))))`,
    );
    bindings.push(
      cursor.rank,
      cursor.rank,
      cursor.updatedAt,
      cursor.updatedAt,
      cursor.id,
    );
  }

  bindings.push(limit + 1);

  const rows = await db
    .prepare(
      `SELECT t.id, t.list_id, t.title, t.notes, t.completed_at, t.due_at,
              t.importance, t.updated_at, l.name AS list_name, m.role
       FROM tasks t
       JOIN lists l ON l.id = t.list_id
       JOIN list_members m ON m.list_id = t.list_id
       WHERE ${conditions.join(" AND ")}
       ORDER BY ${RANK_SQL} ASC, t.updated_at DESC, t.id DESC
       LIMIT ?`,
    )
    .bind(...bindings)
    .all<SearchRow>();
  const hasMore = rows.results.length > limit;
  const page = hasMore ? rows.results.slice(0, limit) : rows.results;
  const last = page[page.length - 1];

  return {
    ok: true,
    results: page.map((row) => ({
      id: row.id,
      listId: row.list_id,
      listName: row.list_name,
      listRole: role(row.role),
      title: row.title,
      snippet: buildSnippet({
        title: row.title,
        notes: row.notes,
        query: input.q,
      }),
      completedAt: row.completed_at,
      dueAt: row.due_at,
      importance: importance(row.importance),
      updatedAt: row.updated_at,
    })),
    nextCursor: hasMore && last ? encodeCursor(last) : null,
  };
}
