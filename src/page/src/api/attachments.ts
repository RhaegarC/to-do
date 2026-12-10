import { apiBaseUrl } from "../auth/msal";
import { ApiError, apiRequest } from "./client";

export type ApiAttachment = {
  id: string;
  taskId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  importStatus: "local" | "ready" | "skipped_too_large" | "skipped_error";
  uploadedBy: string | null;
  createdAt: string;
};

async function errorFromResponse(response: Response): Promise<ApiError> {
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

  return new ApiError(response.status, code, message);
}

export async function fetchAttachments(
  token: string,
  taskId: string,
): Promise<ApiAttachment[]> {
  const body = await apiRequest<{ attachments: ApiAttachment[] }>(
    `/api/v1/tasks/${encodeURIComponent(taskId)}/attachments`,
    token,
  );

  return body.attachments;
}

export async function uploadAttachment(
  token: string,
  taskId: string,
  file: File,
): Promise<ApiAttachment> {
  if (!apiBaseUrl) {
    throw new ApiError(0, "not_configured", "The API is not configured.");
  }

  const form = new FormData();
  form.append("file", file);

  const response = await fetch(
    `${apiBaseUrl}/api/v1/tasks/${encodeURIComponent(taskId)}/attachments`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    },
  );

  if (!response.ok) {
    throw await errorFromResponse(response);
  }

  const body = (await response.json()) as { attachment: ApiAttachment };

  return body.attachment;
}

export async function downloadAttachment(
  token: string,
  attachment: ApiAttachment,
): Promise<Blob> {
  if (!apiBaseUrl) {
    throw new ApiError(0, "not_configured", "The API is not configured.");
  }

  const response = await fetch(
    `${apiBaseUrl}/api/v1/attachments/${encodeURIComponent(attachment.id)}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );

  if (!response.ok) {
    throw await errorFromResponse(response);
  }

  return response.blob();
}

export async function deleteAttachment(token: string, attachmentId: string): Promise<void> {
  await apiRequest<void>(`/api/v1/attachments/${encodeURIComponent(attachmentId)}`, token, {
    method: "DELETE",
  });
}
