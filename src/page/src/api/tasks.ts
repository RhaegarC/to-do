import type { RecurrenceInput } from "../../../shared/recurrence";
import { apiBaseUrl } from "../auth/msal";
import { ApiError, apiRequest } from "./client";

export type TaskImportance = "low" | "normal" | "high";
export type TaskView = "open" | "completed" | "all";

export type ApiStep = {
  id: string;
  taskId: string;
  title: string;
  isCompleted: boolean;
  sortKey: string;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type ApiTask = {
  id: string;
  listName?: string;
  listRole?: "owner" | "editor";
  listId: string;
  title: string;
  notes: string;
  dueAt: string | null;
  dueTimeZone: string | null;
  startAt: string | null;
  reminderAt: string | null;
  importance: TaskImportance;
  completedAt: string | null;
  completedBy: string | null;
  recurrenceRule: string | null;
  recurrenceTimeZone: string | null;
  seriesId: string | null;
  sortKey: string;
  version: number;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  steps: ApiStep[];
};

export type TaskCreate = {
  id?: string;
  title: string;
  notes?: string;
  dueAt?: string | null;
  dueTimeZone?: string | null;
  startAt?: string | null;
  reminderAt?: string | null;
  importance?: TaskImportance;
  sortKey?: string;
  recurrence?: RecurrenceInput;
};

export type TaskUpdate = {
  expectedVersion: number;
  title?: string;
  notes?: string;
  dueAt?: string | null;
  dueTimeZone?: string | null;
  startAt?: string | null;
  reminderAt?: string | null;
  importance?: TaskImportance;
  recurrence?: RecurrenceInput | null;
};

export type StepUpdate = {
  expectedVersion: number;
  title?: string;
  isCompleted?: boolean;
  sortKey?: string;
};

export type TaskSnapshot =
  | { notModified: true; etag: string | null }
  | { notModified: false; tasks: ApiTask[]; etag: string | null };

export async function fetchTaskSnapshot(
  token: string,
  listId: string,
  etag?: string | null,
): Promise<TaskSnapshot> {
  if (!apiBaseUrl) {
    throw new ApiError(0, "not_configured", "The API is not configured.");
  }

  const headers = new Headers({ Authorization: `Bearer ${token}` });
  if (etag) {
    headers.set("If-None-Match", etag);
  }

  const response = await fetch(
    `${apiBaseUrl}/api/v1/lists/${encodeURIComponent(listId)}/tasks?view=all`,
    { headers },
  );

  if (response.status === 304) {
    return { notModified: true, etag: response.headers.get("ETag") ?? etag ?? null };
  }

  if (!response.ok) {
    let code = "request_failed";
    let message = "The request could not be completed.";

    try {
      const body = (await response.json()) as {
        error?: { code?: string; message?: string };
      };
      code = body.error?.code ?? code;
      message = body.error?.message ?? message;
    } catch {
      // Keep the generic message.
    }

    throw new ApiError(response.status, code, message);
  }

  const body = (await response.json()) as { tasks: ApiTask[] };

  return {
    notModified: false,
    tasks: body.tasks,
    etag: response.headers.get("ETag"),
  };
}

export async function fetchTask(token: string, taskId: string): Promise<ApiTask> {
  const body = await apiRequest<{ task: ApiTask }>(
    `/api/v1/tasks/${encodeURIComponent(taskId)}`,
    token,
  );

  return body.task;
}

export async function fetchTasks(
  token: string,
  listId: string,
  view: TaskView = "all",
): Promise<ApiTask[]> {
  const body = await apiRequest<{ tasks: ApiTask[] }>(
    `/api/v1/lists/${encodeURIComponent(listId)}/tasks?view=${view}`,
    token,
  );

  return body.tasks;
}

export async function createTask(
  token: string,
  listId: string,
  input: TaskCreate,
): Promise<ApiTask> {
  const body = await apiRequest<{ task: ApiTask }>(
    `/api/v1/lists/${encodeURIComponent(listId)}/tasks`,
    token,
    { method: "POST", body: JSON.stringify(input) },
  );

  return body.task;
}

export async function updateTask(
  token: string,
  taskId: string,
  update: TaskUpdate,
): Promise<ApiTask> {
  const body = await apiRequest<{ task: ApiTask }>(
    `/api/v1/tasks/${encodeURIComponent(taskId)}`,
    token,
    { method: "PATCH", body: JSON.stringify(update) },
  );

  return body.task;
}

export async function completeTask(
  token: string,
  taskId: string,
  expectedVersion: number,
  completed: boolean,
): Promise<ApiTask> {
  const body = await apiRequest<{ task: ApiTask }>(
    `/api/v1/tasks/${encodeURIComponent(taskId)}/complete`,
    token,
    { method: "POST", body: JSON.stringify({ expectedVersion, completed }) },
  );

  return body.task;
}

export async function reorderTask(
  token: string,
  taskId: string,
  expectedVersion: number,
  sortKey: string,
): Promise<ApiTask> {
  const body = await apiRequest<{ task: ApiTask }>(
    `/api/v1/tasks/${encodeURIComponent(taskId)}/reorder`,
    token,
    { method: "POST", body: JSON.stringify({ expectedVersion, sortKey }) },
  );

  return body.task;
}

export async function moveTask(
  token: string,
  taskId: string,
  expectedVersion: number,
  targetListId: string,
): Promise<ApiTask> {
  const body = await apiRequest<{ task: ApiTask }>(
    `/api/v1/tasks/${encodeURIComponent(taskId)}/move`,
    token,
    { method: "POST", body: JSON.stringify({ expectedVersion, targetListId }) },
  );

  return body.task;
}

export async function deleteTask(token: string, taskId: string): Promise<void> {
  await apiRequest<void>(`/api/v1/tasks/${encodeURIComponent(taskId)}`, token, {
    method: "DELETE",
  });
}

export async function createStep(
  token: string,
  taskId: string,
  title: string,
  options: { id?: string; sortKey?: string } = {},
): Promise<ApiStep> {
  const body = await apiRequest<{ step: ApiStep }>(
    `/api/v1/tasks/${encodeURIComponent(taskId)}/steps`,
    token,
    { method: "POST", body: JSON.stringify({ ...options, title }) },
  );

  return body.step;
}

export async function updateStep(
  token: string,
  stepId: string,
  update: StepUpdate,
): Promise<ApiStep> {
  const body = await apiRequest<{ step: ApiStep }>(
    `/api/v1/steps/${encodeURIComponent(stepId)}`,
    token,
    { method: "PATCH", body: JSON.stringify(update) },
  );

  return body.step;
}

export async function deleteStep(token: string, stepId: string): Promise<void> {
  await apiRequest<void>(`/api/v1/steps/${encodeURIComponent(stepId)}`, token, {
    method: "DELETE",
  });
}
