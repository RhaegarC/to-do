import { describe, expect, it } from "vitest";
import { createGraphClient } from "../../worker/imports/graph";
import { defaultImportProcessor, type ImportJobRecord } from "../../worker/imports/processor";

const job: ImportJobRecord = {
  id: "job-1",
  userId: "user-1",
  status: "running",
  includeShared: false,
  phase: "lists",
  cursor: null,
  counts: {},
  summary: null,
  error: null,
  startedAt: "2026-12-10T00:00:00.000Z",
  updatedAt: "2026-12-10T00:00:00.000Z",
  completedAt: null,
};

function clientFor(status: number, body: unknown = {}) {
  return createGraphClient(async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: status === 429 || status === 503 ? { "Retry-After": "30" } : {},
    }),
  );
}

const db = {} as D1Database;

describe("Graph client fixture handling", () => {
  it("maps success, throttling, unauthorized, and provider errors", async () => {
    expect(await clientFor(200, { value: [] }).get("token", "/me/todo/lists")).toEqual({
      status: "ok",
      data: { value: [] },
    });
    expect(await clientFor(429).get("token", "/me/todo/lists")).toEqual({
      status: "throttled",
      retryAfterSeconds: 30,
    });
    expect(await clientFor(503).get("token", "/me/todo/lists")).toEqual({
      status: "throttled",
      retryAfterSeconds: 30,
    });
    expect(await clientFor(401).get("token", "/me/todo/lists")).toEqual({
      status: "unauthorized",
    });
    expect(await clientFor(500).get("token", "/me/todo/lists")).toMatchObject({
      status: "error",
    });
  });
});

describe("default import processor", () => {
  it("pauses on throttling and reports token expiry", async () => {
    const paused = await defaultImportProcessor({
      db,
      job,
      graph: clientFor(429),
      graphToken: "token",
      cursor: null,
    });
    expect(paused).toMatchObject({
      status: "paused",
      reason: "throttled",
      retryAfterSeconds: 30,
    });

    const expired = await defaultImportProcessor({
      db,
      job,
      graph: clientFor(401),
      graphToken: "token",
      cursor: null,
    });
    expect(expired.status).toBe("token_expired");
  });

  it("completes a bounded Graph probe", async () => {
    const result = await defaultImportProcessor({
      db,
      job,
      graph: clientFor(200, { value: [{ id: "1" }, { id: "2" }] }),
      graphToken: "token",
      cursor: null,
    });

    expect(result).toMatchObject({
      status: "completed",
      counts: { lists: 2 },
    });
  });
});
