import { env } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../app";

describe("structured request logs", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("logs a request ID and redacts invite capability tokens", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const response = await createApp().request(
      "/api/v1/invites/secret-invite-token/preview",
      {},
      { ...env, LOG_REQUESTS: "true" } as typeof env,
    );
    const entry = JSON.parse(String(spy.mock.calls[0]?.[0])) as Record<string, unknown>;

    expect(entry).toMatchObject({
      type: "request",
      method: "GET",
      path: "/api/v1/invites/[redacted]/preview",
      status: response.status,
    });
    expect(entry.requestId).toBe(response.headers.get("X-Request-Id"));
    expect(JSON.stringify(entry)).not.toContain("secret-invite-token");
    expect(JSON.stringify(entry)).not.toContain("@");
  });
});
