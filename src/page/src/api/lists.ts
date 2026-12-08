import { apiRequest } from "./client";

export { ApiError } from "./client";

export type ListRole = "owner" | "editor" | "viewer";

export type ApiList = {
  id: string;
  name: string;
  sortKey: string;
  isDefault: boolean;
  role: ListRole;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type ListUpdate = {
  expectedVersion: number;
  name?: string;
  sortKey?: string;
  isDefault?: boolean;
};

export async function fetchLists(token: string): Promise<ApiList[]> {
  const body = await apiRequest<{ lists: ApiList[] }>("/api/v1/lists", token);

  return body.lists;
}

export async function createList(token: string, name: string): Promise<ApiList> {
  const body = await apiRequest<{ list: ApiList }>("/api/v1/lists", token, {
    method: "POST",
    body: JSON.stringify({ name }),
  });

  return body.list;
}

export async function updateList(
  token: string,
  listId: string,
  update: ListUpdate,
): Promise<ApiList> {
  const body = await apiRequest<{ list: ApiList }>(
    `/api/v1/lists/${encodeURIComponent(listId)}`,
    token,
    {
      method: "PATCH",
      body: JSON.stringify(update),
    },
  );

  return body.list;
}

export async function deleteList(token: string, listId: string): Promise<void> {
  await apiRequest<void>(`/api/v1/lists/${encodeURIComponent(listId)}`, token, {
    method: "DELETE",
  });
}
