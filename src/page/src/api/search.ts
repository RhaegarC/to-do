import { apiRequest } from "./client";

export type SearchState = "open" | "completed" | "all";

export type SearchResult = {
  id: string;
  listId: string;
  listName: string;
  listRole: "owner" | "editor" | "viewer";
  title: string;
  snippet: string;
  completedAt: string | null;
  dueAt: string | null;
  importance: "low" | "normal" | "high";
  updatedAt: string;
};

export type SearchResponse = {
  results: SearchResult[];
  nextCursor: string | null;
};

export async function searchTasks(
  token: string,
  query: string,
  state: SearchState,
  cursor?: string | null,
): Promise<SearchResponse> {
  const params = new URLSearchParams({
    q: query,
    state,
    limit: "50",
  });

  if (cursor) {
    params.set("cursor", cursor);
  }

  return apiRequest<SearchResponse>(`/api/v1/search?${params.toString()}`, token);
}
