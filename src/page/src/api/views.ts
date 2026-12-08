import { apiRequest } from "./client";
import type { ApiTask, TaskImportance } from "./tasks";

export type SmartView = "my-day" | "planned" | "important" | "tasks" | "completed";

export type ViewTask = ApiTask & {
  listName: string;
  listRole: "owner" | "editor" | "viewer";
};

export type ViewGroup = {
  key: string;
  label: string;
  tasks: ViewTask[];
};

export type ViewResponse = {
  view: SmartView;
  groups: ViewGroup[];
  nextCursor: string | null;
};

export async function fetchView(
  token: string,
  view: SmartView,
  cursor?: string | null,
): Promise<ViewResponse> {
  const params = new URLSearchParams({ limit: "50" });
  if (cursor) {
    params.set("cursor", cursor);
  }

  return apiRequest<ViewResponse>(
    `/api/v1/views/${view}?${params.toString()}`,
    token,
  );
}

export async function addToMyDay(token: string, taskId: string): Promise<void> {
  await apiRequest<void>(`/api/v1/tasks/${encodeURIComponent(taskId)}/my-day`, token, {
    method: "POST",
  });
}

export async function removeFromMyDay(token: string, taskId: string): Promise<void> {
  await apiRequest<void>(`/api/v1/tasks/${encodeURIComponent(taskId)}/my-day`, token, {
    method: "DELETE",
  });
}

export type { TaskImportance };
