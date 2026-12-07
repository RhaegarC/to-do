import { apiBaseUrl } from "../auth/msal";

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

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details: unknown = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function apiRequest<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  if (!apiBaseUrl) {
    throw new ApiError(0, "not_configured", "The API is not configured.");
  }

  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${apiBaseUrl}${path}`, { ...init, headers });

  if (!response.ok) {
    let code = "request_failed";
    let message = "The request could not be completed.";
    let details: unknown = null;

    try {
      const body = (await response.json()) as {
        error?: { code?: string; message?: string; details?: unknown };
      };
      code = body.error?.code ?? code;
      message = body.error?.message ?? message;
      details = body.error?.details ?? null;
    } catch {
      // Keep the generic message when the response is not JSON.
    }

    throw new ApiError(response.status, code, message, details);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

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
