import { apiBaseUrl } from "../auth/msal";
import { ApiError, apiRequest } from "./client";

export type ExportAttachmentLink = {
  attachmentId: string;
  taskId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  url: string;
  expiresAt: string;
};

export type ExportDownload = {
  version: 1;
  exportedAt: string;
  user: { id: string; email: string | null; displayName: string };
  settings: Record<string, unknown> | null;
  memberships: Array<{ listId: string; role: string; joinedAt: string }>;
  lists: Array<{
    id: string;
    name: string;
    role: string;
    memberCount: number;
    tasks: Array<{ id: string; attachments: unknown[] }>;
  }>;
  attachmentManifest: ExportAttachmentLink[];
};

export async function fetchExport(token: string): Promise<ExportDownload> {
  return apiRequest<ExportDownload>("/api/v1/me/export", token);
}

export async function downloadExportAttachment(
  token: string,
  link: ExportAttachmentLink,
): Promise<Blob> {
  if (!apiBaseUrl) {
    throw new ApiError(0, "not_configured", "The API is not configured.");
  }

  const response = await fetch(`${apiBaseUrl}${link.url}`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!response.ok) {
    let message = "The attachment could not be downloaded.";

    try {
      const body = (await response.json()) as { error?: { message?: string } };
      message = body.error?.message ?? message;
    } catch {
      // Keep the generic message.
    }

    throw new ApiError(response.status, "download_failed", message);
  }

  return response.blob();
}
