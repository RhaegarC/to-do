import { describe, expect, it } from "vitest";
import { redactPath, requestLog } from "../../http/logging";

describe("request logging", () => {
  it("redacts invite and export capability paths", () => {
    expect(redactPath("/api/v1/invites/secret-token/preview")).toBe(
      "/api/v1/invites/[redacted]/preview",
    );
    expect(redactPath("/api/v1/me/export/attachments/attachment-1")).toBe(
      "/api/v1/me/export/attachments/[redacted]",
    );
    expect(redactPath("/api/v1/lists/list-1/tasks")).toBe(
      "/api/v1/lists/list-1/tasks",
    );
  });

  it("emits an allowlisted structured record without email or content", () => {
    const entry = requestLog({
      requestId: "request-1",
      method: "GET",
      path: "/api/v1/lists/list-1/tasks",
      status: 200,
      durationMs: 12,
      userId: "object-id",
    });

    expect(entry).toEqual({
      type: "request",
      requestId: "request-1",
      method: "GET",
      path: "/api/v1/lists/list-1/tasks",
      status: 200,
      durationMs: 12,
      userId: "object-id",
    });
    expect(JSON.stringify(entry)).not.toContain("@");
  });
});
