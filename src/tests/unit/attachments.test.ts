import { describe, expect, it } from "vitest";
import { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS_PER_TASK } from "../../shared/constants";
import {
  attachmentContentType,
  contentDispositionHeader,
  isAttachmentCountAllowed,
  isAttachmentSizeAllowed,
  sanitizeFileName,
} from "../../shared/attachments";

describe("attachment validation and headers", () => {
  it("sanitizes path separators, control characters, and long names", () => {
    expect(sanitizeFileName("../../secret.txt")).toBe("secret.txt");
    expect(sanitizeFileName("bad<>name?.txt")).toBe("bad--name-.txt");
    expect(sanitizeFileName("\u0000\n")).toBe("file");
    expect(sanitizeFileName(`${"a".repeat(300)}.txt`)).toHaveLength(255);
  });

  it("normalizes content types", () => {
    expect(attachmentContentType("text/plain")).toBe("text/plain");
    expect(attachmentContentType("text/plain\r\nX-Evil: 1")).toBe("text/plainX-Evil: 1");
    expect(attachmentContentType("")).toBe("application/octet-stream");
    expect(attachmentContentType(null)).toBe("application/octet-stream");
  });

  it("enforces the 25 MiB and 5-file boundaries", () => {
    expect(isAttachmentSizeAllowed(MAX_ATTACHMENT_BYTES)).toBe(true);
    expect(isAttachmentSizeAllowed(MAX_ATTACHMENT_BYTES + 1)).toBe(false);
    expect(isAttachmentCountAllowed(MAX_ATTACHMENTS_PER_TASK - 1)).toBe(true);
    expect(isAttachmentCountAllowed(MAX_ATTACHMENTS_PER_TASK)).toBe(false);
  });

  it("builds a forced-download content disposition with an encoded filename", () => {
    const header = contentDispositionHeader("quarterly résumé.pdf");

    expect(header).toContain("attachment;");
    expect(header).toContain("filename*=UTF-8''");
    expect(header).toContain("r%C3%A9sum%C3%A9.pdf");
  });
});
