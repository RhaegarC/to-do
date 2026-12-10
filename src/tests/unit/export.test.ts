import { describe, expect, it } from "vitest";
import {
  EXPORT_LINK_TTL_MS,
  signExportLink,
  verifyExportLink,
} from "../../shared/export";

const secret = "test-export-secret";

describe("export attachment links", () => {
  it("signs a 15-minute, user-bound attachment link", async () => {
    const now = 1_800_000_000_000;
    const token = await signExportLink(secret, "user-1", "attachment-1", now + EXPORT_LINK_TTL_MS);

    expect(EXPORT_LINK_TTL_MS).toBe(15 * 60_000);
    expect(await verifyExportLink(secret, token, "user-1", now)).toEqual({
      attachmentId: "attachment-1",
    });
  });

  it("rejects expiry, another user, a wrong secret, and tampering", async () => {
    const now = 1_800_000_000_000;
    const token = await signExportLink(secret, "user-1", "attachment-1", now + 60_000);

    expect(await verifyExportLink(secret, token, "user-1", now + 60_001)).toBeNull();
    expect(await verifyExportLink(secret, token, "user-2", now)).toBeNull();
    expect(await verifyExportLink("other-secret", token, "user-1", now)).toBeNull();
    expect(await verifyExportLink(secret, `${token}x`, "user-1", now)).toBeNull();
    expect(await verifyExportLink(secret, "not-a-token", "user-1", now)).toBeNull();
  });
});
