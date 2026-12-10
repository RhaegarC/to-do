import { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS_PER_TASK } from "./constants";

export function sanitizeFileName(value: string): string {
  const base = value.split(/[\\/]/).pop() ?? "file";
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[<>:"|?*]/g, "-")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) {
    return "file";
  }

  return cleaned.slice(0, 255);
}

export function attachmentContentType(value: string | null | undefined): string {
  const cleaned = (value ?? "").replace(/[\r\n]/g, "").trim();

  return cleaned ? cleaned.slice(0, 255) : "application/octet-stream";
}

export function isAttachmentSizeAllowed(size: number): boolean {
  return Number.isFinite(size) && size >= 0 && size <= MAX_ATTACHMENT_BYTES;
}

export function isAttachmentCountAllowed(count: number): boolean {
  return count < MAX_ATTACHMENTS_PER_TASK;
}

export function contentDispositionHeader(fileName: string): string {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  const encoded = encodeURIComponent(fileName).replace(/['()]/g, (character) =>
    `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );

  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
