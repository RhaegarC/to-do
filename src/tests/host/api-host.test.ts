import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createApp } from "../../worker/app";
import { JSON_BODY_LIMIT_BYTES } from "../../worker/http/body-limit";
import { parseJsonBody, parseParams, parseQuery } from "../../worker/http/validation";
import type { Env } from "../../worker/types";

type ErrorBody = {
  error: {
    code: string;
    message: string;
    details: unknown;
    requestId: string;
  };
};

const testEnv = {
  ALLOWED_ORIGINS: "http://localhost:5173",
} as unknown as Env;

const corsEnv = {
  ALLOWED_ORIGINS: "http://localhost:5173,https://*.todo-dev.pages.dev",
} as unknown as Env;
const corsApp = createApp();

function createTestApp() {
  const app = createApp();

  app.post("/_test/body", async (c) => {
    const parsed = await parseJsonBody(c, z.object({ name: z.string().min(1) }));

    return parsed.ok ? c.json(parsed.data) : parsed.response;
  });

  app.get("/_test/query", (c) => {
    const parsed = parseQuery(c, z.object({ limit: z.coerce.number().int().min(1).max(100) }));

    return parsed.ok ? c.json(parsed.data) : parsed.response;
  });

  app.get("/_test/params/:id", (c) => {
    const parsed = parseParams(c, z.object({ id: z.string().regex(/^\d+$/) }));

    return parsed.ok ? c.json(parsed.data) : parsed.response;
  });

  app.get("/_test/throw", () => {
    throw new Error("boom");
  });

  return app;
}

describe("API host conventions", () => {
  it("serves a liveness health check with a request ID", async () => {
    const response = await SELF.fetch("https://example.com/health");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
    expect(response.headers.get("X-Request-Id")).toBeTruthy();
  });

  it("returns the error envelope for unknown routes", async () => {
    const response = await SELF.fetch("https://example.com/missing");
    const body = (await response.json()) as ErrorBody;

    expect(response.status).toBe(404);
    expect(body.error.code).toBe("not_found");
    expect(body.error.requestId).toBe(response.headers.get("X-Request-Id"));
    expect(JSON.stringify(body)).not.toContain("stack");
  });

  it("protects the versioned API prefix", async () => {
    const response = await SELF.fetch("https://example.com/api/v1/unknown");
    const body = (await response.json()) as ErrorBody;

    expect(response.status).toBe(401);
    expect(body.error.code).toBe("unauthorized");
    expect(body.error.requestId).toBe(response.headers.get("X-Request-Id"));
    expect(body.error.requestId).toBeTruthy();
  });

  it("allows the configured origin and rejects an unknown origin", async () => {
    const allowed = await corsApp.request(
      "/health",
      {
        method: "OPTIONS",
        headers: {
          Origin: "http://localhost:5173",
          "Access-Control-Request-Method": "GET",
          "Access-Control-Request-Headers": "Authorization, Content-Type",
        },
      },
      corsEnv,
    );

    expect(allowed.status).toBe(204);
    expect(allowed.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:5173");
    expect(allowed.headers.get("Access-Control-Allow-Methods")?.toLowerCase()).toContain("get");
    expect(allowed.headers.get("Access-Control-Allow-Headers")?.toLowerCase()).toContain(
      "authorization",
    );
    expect(allowed.headers.get("Access-Control-Allow-Credentials")).toBeNull();

    const denied = await corsApp.request(
      "/health",
      {
        method: "OPTIONS",
        headers: {
          Origin: "https://evil.example",
          "Access-Control-Request-Method": "GET",
        },
      },
      corsEnv,
    );

    expect(denied.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("allows a dev Pages preview origin by pattern", async () => {
    const response = await corsApp.request(
      "/health",
      {
        method: "OPTIONS",
        headers: {
          Origin: "https://preview.todo-dev.pages.dev",
          "Access-Control-Request-Method": "GET",
        },
      },
      corsEnv,
    );

    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://preview.todo-dev.pages.dev",
    );
  });

  it("does not expose a stack trace for an unsupported method", async () => {
    const response = await SELF.fetch("https://example.com/health", { method: "DELETE" });
    const text = await response.text();

    expect([404, 405]).toContain(response.status);
    expect(text).not.toContain("stack");
    expect(text).not.toContain("Error:");
  });

  it("validates JSON bodies and rejects malformed JSON", async () => {
    const app = createTestApp();

    const invalid = await app.request(
      "/_test/body",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      },
      testEnv,
    );
    const invalidBody = (await invalid.json()) as ErrorBody;

    expect(invalid.status).toBe(422);
    expect(invalidBody.error.code).toBe("validation_failed");
    expect(invalidBody.error.requestId).toBe(invalid.headers.get("X-Request-Id"));
    expect(JSON.stringify(invalidBody.error.details)).toContain("name");

    const malformed = await app.request(
      "/_test/body",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{",
      },
      testEnv,
    );

    expect(malformed.status).toBe(400);
  });

  it("validates query strings and path params", async () => {
    const app = createTestApp();

    const invalidQuery = await app.request("/_test/query?limit=abc", undefined, testEnv);
    expect(invalidQuery.status).toBe(422);

    const invalidParam = await app.request("/_test/params/abc", undefined, testEnv);
    expect(invalidParam.status).toBe(422);
  });

  it("rejects a JSON body over 1 MB", async () => {
    const app = createTestApp();
    const response = await app.request(
      "/_test/body",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "x".repeat(JSON_BODY_LIMIT_BYTES + 1),
      },
      testEnv,
    );
    const body = (await response.json()) as ErrorBody;

    expect(response.status).toBe(413);
    expect(body.error.code).toBe("payload_too_large");
  });

  it("returns a generic 500 envelope without exposing the thrown error", async () => {
    const app = createTestApp();
    const response = await app.request("/_test/throw", undefined, testEnv);
    const body = (await response.json()) as ErrorBody;

    expect(response.status).toBe(500);
    expect(body.error.code).toBe("internal_error");
    expect(JSON.stringify(body)).not.toContain("boom");
    expect(JSON.stringify(body)).not.toContain("stack");
  });
});
