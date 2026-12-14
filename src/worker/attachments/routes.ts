import { Hono } from "hono";
import { contentDispositionHeader } from "../../shared/attachments";
import { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS_PER_TASK } from "../../shared/constants";
import { UPLOAD_RATE_LIMIT_PER_MINUTE } from "../../shared/limits";
import { taskParamsSchema } from "../../shared/schemas";
import { getCurrentUser } from "../auth/current-user";
import { errorResponse, type AppEnv } from "../http/errors";
import { killSwitchEnabled, killSwitchResponse } from "../http/kill-switch";
import { consumeRateLimit } from "../http/rate-counter";
import { parseParams } from "../http/validation";
import {
  deleteAttachment,
  getAttachment,
  listTaskAttachments,
  uploadAttachment,
} from "./service";

export const taskAttachmentRoutes = new Hono<AppEnv>();
export const attachmentRoutes = new Hono<AppEnv>();

taskAttachmentRoutes.get("/:id/attachments", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, taskParamsSchema);

  if (!params.ok) {
    return params.response;
  }

  const result = await listTaskAttachments(c.env.DB, user.id, params.data.id);

  if (!result.ok) {
    return errorResponse(c, 404, "not_found", "Task not found");
  }

  return c.json({ attachments: result.attachments });
});

taskAttachmentRoutes.post("/:id/attachments", async (c) => {
  if (killSwitchEnabled(c.env)) {
    return killSwitchResponse(c);
  }

  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, taskParamsSchema);

  if (!params.ok) {
    return params.response;
  }

  const limit = await consumeRateLimit(
    c.env.DB,
    `upload:${user.id}`,
    UPLOAD_RATE_LIMIT_PER_MINUTE,
    60_000,
  );

  if (!limit.allowed) {
    c.header("Retry-After", String(limit.retryAfterSeconds));
    return errorResponse(c, 429, "rate_limited", "Too many uploads; try again later");
  }

  const declaredLength = Number(c.req.header("content-length") ?? "0");

  if (
    Number.isFinite(declaredLength) &&
    declaredLength > MAX_ATTACHMENT_BYTES + 1_048_576
  ) {
    return errorResponse(c, 413, "payload_too_large", "Attachment exceeds 25 MiB");
  }

  let file: FormDataEntryValue | null;

  try {
    const form = await c.req.raw.formData();
    file = form.get("file");
  } catch {
    return errorResponse(c, 400, "bad_request", "Upload must be multipart form data");
  }

  if (!(file instanceof File)) {
    return errorResponse(c, 422, "validation_failed", "A file field is required");
  }

  const result = await uploadAttachment(c.env.DB, c.env.BUCKET, user.id, params.data.id, file);

  if (!result.ok) {
    switch (result.reason) {
      case "not_found":
        return errorResponse(c, 404, "not_found", "Task not found");
      case "forbidden":
        return errorResponse(c, 403, "forbidden", "You cannot upload to this task");
      case "limit":
        return errorResponse(
          c,
          422,
          "validation_failed",
          `A task can have at most ${MAX_ATTACHMENTS_PER_TASK} attachments`,
        );
      case "too_large":
        return errorResponse(c, 413, "payload_too_large", "Attachment exceeds 25 MiB");
      case "storage":
        return errorResponse(c, 500, "internal_error", "Attachment storage failed");
    }
  }

  return c.json({ attachment: result.attachment }, 201);
});

attachmentRoutes.get("/:id", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, taskParamsSchema);

  if (!params.ok) {
    return params.response;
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

attachmentRoutes.delete("/:id", async (c) => {
  const user = await getCurrentUser(c);

  if (!user) {
    return errorResponse(c, 401, "unauthorized", "Authentication required");
  }

  const params = parseParams(c, taskParamsSchema);

  if (!params.ok) {
    return params.response;
  }

  const result = await deleteAttachment(c.env.DB, c.env.BUCKET, user.id, params.data.id);

  if (!result.ok) {
    return errorResponse(c, 404, "not_found", "Attachment not found");
  }

  return c.body(null, 204);
});
