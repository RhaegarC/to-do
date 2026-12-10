import { describe, expect, it } from "vitest";
import { createGraphClient } from "../../worker/imports/graph";
import {
  defaultImportProcessor,
  type ImportJobRecord,
} from "../../worker/imports/processor";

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

  it("downloads attachment content and maps binary failures", async () => {
    const binary = createGraphClient(async () =>
      new Response("hello", {
        status: 200,
        headers: { "Content-Length": "5", "Content-Type": "text/plain" },
      }),
    );
    const downloaded = await binary.getBinary?.(
      "token",
      "/me/todo/lists/list/tasks/task/attachments/attachment/$value",
    );

    expect(downloaded).toMatchObject({ status: "ok", contentLength: 5 });
    if (downloaded?.status === "ok") {
      expect(await new Response(downloaded.body).text()).toBe("hello");
    }

    expect(await clientFor(401).getBinary?.("token", "/value")).toEqual({
      status: "unauthorized",
    });
    expect(await clientFor(429).getBinary?.("token", "/value")).toEqual({
      status: "throttled",
      retryAfterSeconds: 30,
    });
    expect(await clientFor(404).getBinary?.("token", "/value")).toMatchObject({
      status: "error",
    });
  });

  it("surfaces provider error codes with an actionable hint", async () => {
    const result = await clientFor(403, {
      error: {
        code: "MailboxNotEnabledForRESTAPI",
        message: "The mailbox is either inactive, soft-deleted, or is hosted on-premise.",
      },
    }).get("token", "/me/todo/lists");

    expect(result).toMatchObject({
      status: "error",
      message: expect.stringContaining("MailboxNotEnabledForRESTAPI"),
    });
    expect(result).toMatchObject({
      message: expect.stringContaining("administrator"),
    });
  });
});

describe("Graph import processor failures", () => {
  it("pauses on throttling before touching the store", async () => {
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
  });

  it("reports an expired token before touching the store", async () => {
    const expired = await defaultImportProcessor({
      db,
      job,
      graph: clientFor(401),
      graphToken: "token",
      cursor: null,
    });
    expect(expired.status).toBe("token_expired");
  });

  it("fails with the provider message when Graph rejects the request", async () => {
    const failed = await defaultImportProcessor({
      db,
      job,
      graph: clientFor(500),
      graphToken: "token",
      cursor: null,
    });
    expect(failed).toMatchObject({
      status: "failed",
      error: "Graph request failed (500)",
    });
  });
});
