import {
  attachmentContentType,
  isAttachmentCountAllowed,
  isAttachmentSizeAllowed,
  sanitizeFileName,
} from "../../shared/attachments";
import { MAX_ATTACHMENT_BYTES } from "../../shared/constants";
import { canEditTasks } from "../../shared/roles";
import { tombstoneImportedEntity } from "../imports/tombstones";
import { getTaskForUser } from "../tasks/service";

export type AttachmentRecord = {
  id: string;
  taskId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  importStatus: "local" | "ready" | "skipped_too_large" | "skipped_error";
  uploadedBy: string | null;
  createdAt: string;
};

export type AttachmentUploadResult =
  | { ok: true; attachment: AttachmentRecord }
  | { ok: false; reason: "not_found" | "forbidden" | "limit" | "too_large" | "storage" };

export type AttachmentDeleteResult =
  | { ok: true }
  | { ok: false; reason: "not_found" };

export type AttachmentAccessResult =
  | {
      ok: true;
      attachment: AttachmentRecord;
      body: ReadableStream;
      etag: string | null;
    }
  | { ok: false; reason: "not_found" };

type AttachmentRow = {
  id: string;
  task_id: string;
  file_name: string;
  content_type: string;
  size_bytes: number;
  import_status: string;
  uploaded_by: string | null;
  created_at: string;
  r2_key: string;
};

function toRecord(row: AttachmentRow): AttachmentRecord {
  return {
    id: row.id,
    taskId: row.task_id,
    fileName: row.file_name,
    contentType: row.content_type,
    sizeBytes: row.size_bytes,
    importStatus: row.import_status as AttachmentRecord["importStatus"],
    uploadedBy: row.uploaded_by,
    createdAt: row.created_at,
  };
}

async function attachmentForMember(
  db: D1Database,
  attachmentId: string,
  userId: string,
): Promise<{ attachment: AttachmentRow; role: string } | null> {
  const row = await db
    .prepare(
      `SELECT a.id, a.task_id, a.file_name, a.content_type, a.size_bytes,
              a.import_status, a.uploaded_by, a.created_at, a.r2_key, m.role
       FROM attachments a
       JOIN tasks t ON t.id = a.task_id
       JOIN list_members m ON m.list_id = t.list_id
       WHERE a.id = ? AND m.user_id = ?`,
    )
    .bind(attachmentId, userId)
    .first<AttachmentRow & { role: string }>();

  return row ? { attachment: row, role: row.role } : null;
}

export async function listTaskAttachments(
  db: D1Database,
  userId: string,
  taskId: string,
): Promise<
  { ok: true; attachments: AttachmentRecord[] } | { ok: false; reason: "not_found" }
> {
  const access = await getTaskForUser(db, taskId, userId);

  if (!access.ok) {
    return { ok: false, reason: "not_found" };
  }

  const rows = await db
    .prepare(
      `SELECT id, task_id, file_name, content_type, size_bytes, import_status,
              uploaded_by, created_at, r2_key
       FROM attachments WHERE task_id = ? ORDER BY created_at ASC`,
    )
    .bind(taskId)
    .all<AttachmentRow>();

  return { ok: true, attachments: rows.results.map(toRecord) };
}

export async function uploadAttachment(
  db: D1Database,
  bucket: R2Bucket,
  userId: string,
  taskId: string,
  file: File,
): Promise<AttachmentUploadResult> {
  const access = await getTaskForUser(db, taskId, userId);

  if (!access.ok) {
    return { ok: false, reason: "not_found" };
  }

  if (!canEditTasks(access.role)) {
    return { ok: false, reason: "forbidden" };
  }

  const count = await db
    .prepare("SELECT COUNT(*) AS total FROM attachments WHERE task_id = ?")
    .bind(taskId)
    .first<{ total: number }>();

  if (!isAttachmentCountAllowed(count?.total ?? 0)) {
    return { ok: false, reason: "limit" };
  }

  if (!isAttachmentSizeAllowed(file.size) || file.size > MAX_ATTACHMENT_BYTES) {
    return { ok: false, reason: "too_large" };
  }

  const id = crypto.randomUUID();
  const r2Key = `attachments/${id}`;
  const fileName = sanitizeFileName(file.name);
  const contentType = attachmentContentType(file.type);
  const now = new Date().toISOString();

  try {
    await bucket.put(r2Key, file.stream(), {
      httpMetadata: { contentType },
    });
  } catch {
    return { ok: false, reason: "storage" };
  }

  try {
    await db
      .prepare(
        `INSERT INTO attachments
           (id, task_id, uploaded_by, r2_key, file_name, content_type, size_bytes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(id, taskId, userId, r2Key, fileName, contentType, file.size, now)
      .run();
  } catch {
    await bucket.delete(r2Key).catch(() => undefined);
    return { ok: false, reason: "storage" };
  }

  return {
    ok: true,
    attachment: {
      id,
      taskId,
      fileName,
      contentType,
      sizeBytes: file.size,
      importStatus: "local",
      uploadedBy: userId,
      createdAt: now,
    },
  };
}

export async function getAttachment(
  db: D1Database,
  bucket: R2Bucket,
  userId: string,
  attachmentId: string,
): Promise<AttachmentAccessResult> {
  const access = await attachmentForMember(db, attachmentId, userId);

  if (!access) {
    return { ok: false, reason: "not_found" };
  }

  const object = await bucket.get(access.attachment.r2_key);

  if (!object?.body) {
    return { ok: false, reason: "not_found" };
  }

  return {
    ok: true,
    attachment: toRecord(access.attachment),
    body: object.body,
    etag: object.httpEtag,
  };
}

export async function deleteAttachment(
  db: D1Database,
  bucket: R2Bucket,
  userId: string,
  attachmentId: string,
): Promise<AttachmentDeleteResult> {
  const access = await attachmentForMember(db, attachmentId, userId);

  if (!access) {
    return { ok: false, reason: "not_found" };
  }

  await tombstoneImportedEntity(db, userId, "attachment", attachmentId);
  await db.prepare("DELETE FROM attachments WHERE id = ?").bind(attachmentId).run();

  // The row is authoritative. A failed object delete is reconciled by maintenance.
  await bucket.delete(access.attachment.r2_key).catch(() => undefined);

  return { ok: true };
}
