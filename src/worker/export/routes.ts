import { Hono } from "hono";
import { contentDispositionHeader } from "../../shared/attachments";
import { API_PREFIX } from "../../shared/constants";
import { EXPORT_LINK_TTL_MS, signExportLink, verifyExportLink } from "../../shared/export";
import { taskParamsSchema } from "../../shared/schemas";
import { getAttachment } from "../attachments/service";
import { getCurrentUser } from "../auth/current-user";
import { errorResponse, type AppEnv } from "../http/errors";
import { parseParams } from "../http/validation";
import {
  collectExport,
  exportRetryAfter,
  recordExport,
  type ExportPayload,
} from "./service";

type ExportAttachmentLink = {
  attachmentId: string;
  taskId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  url: string;
  expiresAt: string;
};

export const exportRoutes = new Hono<AppEnv>();

exportRoutes.get("/export", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const secret = c.env.EXPORT_SIGNING_SECRET;

  if (!secret) {
    return errorResponse(c, 500, "internal_error", "Export signing is not configured");
  }

  const retryAfter = await exportRetryAfter(c.env.DB, user.id);

  if (retryAfter !== null) {
    c.header("Retry-After", String(retryAfter));
    return errorResponse(c, 429, "rate_limited", "An export was created recently");
  }

  const collection = await collectExport(c.env.DB, user.id);

  if (!collection) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const now = Date.now();
  const expiresAt = new Date(now + EXPORT_LINK_TTL_MS).toISOString();
  const attachmentManifest: ExportAttachmentLink[] = [];

  for (const list of collection.payload.lists) {
    for (const task of list.tasks) {
      for (const attachment of task.attachments) {
        if (
          attachment.importStatus === "skipped_too_large" ||
          attachment.importStatus === "skipped_error"
        ) {
          continue;
        }

        const token = await signExportLink(
          secret,
          user.id,
          attachment.id,
          now + EXPORT_LINK_TTL_MS,
        );
        attachmentManifest.push({
          attachmentId: attachment.id,
          taskId: task.id,
          fileName: attachment.fileName,
          contentType: attachment.contentType,
          sizeBytes: attachment.sizeBytes,
          url: `${API_PREFIX}/me/export/attachments/${encodeURIComponent(
            attachment.id,
          )}?token=${encodeURIComponent(token)}`,
          expiresAt,
        });
      }
    }
  }

  await recordExport(c.env.DB, user.id, collection.counts);

  const body: ExportPayload & { attachmentManifest: ExportAttachmentLink[] } = {
    ...collection.payload,
    attachmentManifest,
  };
  const date = body.exportedAt.slice(0, 10);

  return new Response(JSON.stringify(body), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="todo-export-${date}.json"`,
      "Cache-Control": "private, no-store",
    },
  });
});

exportRoutes.get("/export/attachments/:id", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const secret = c.env.EXPORT_SIGNING_SECRET;

  if (!secret) {
    return errorResponse(c, 500, "internal_error", "Export signing is not configured");
  }

  const params = parseParams(c, taskParamsSchema);

  if (!params.ok) {
    return params.response;
  }

  const token = c.req.query("token") ?? "";
  const verified = await verifyExportLink(secret, token, user.id);

  if (!verified || verified.attachmentId !== params.data.id) {
    return errorResponse(c, 403, "forbidden", "Export link is invalid or expired");
  }

  const result = await getAttachment(c.env.DB, c.env.BUCKET, user.id, params.data.id);

  if (!result.ok) {
    return errorResponse(c, 404, "not_found", "Attachment not found");
  }

  const headers = new Headers({
    "Content-Type": result.attachment.contentType,
    "Content-Length": String(result.attachment.sizeBytes),
    "Content-Disposition": contentDispositionHeader(result.attachment.fileName),
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store",
  });

  if (result.etag) {
    headers.set("ETag", result.etag);
  }

  return new Response(result.body, { headers });
});
