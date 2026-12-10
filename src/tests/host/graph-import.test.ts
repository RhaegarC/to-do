import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { EntraClaims } from "../../worker/auth/types";
import { createApp } from "../../worker/app";
import type { GraphClient, GraphResult } from "../../worker/imports/graph";
import { defaultImportProcessor } from "../../worker/imports/processor";
import { completedTask, ownedList } from "../fixtures/graph-content";

type Job = {
  id: string;
  status: string;
  cursor: string | null;
  counts: Record<string, number>;
  summary: Record<string, unknown> | null;
};

function identity(): EntraClaims {
  return {
    oid: crypto.randomUUID(),
    tid: crypto.randomUUID(),
    name: "Graph Host User",
    preferred_username: "graph-host@example.com",
    email: "graph-host@example.com",
  };
}

function graph(): GraphClient {
  return {
    async get<T>(_token: string, path: string): Promise<GraphResult<T>> {
      if (path.startsWith("/me/todo/lists?")) {
        return { status: "ok", data: { value: [ownedList] } as T };
      }

      if (path.includes("/list-owned/tasks")) {
        return { status: "ok", data: { value: [completedTask] } as T };
      }

      return { status: "error", message: `unexpected Graph path: ${path}` };
    },
  };
}

function appFor(claims: EntraClaims) {
  return createApp({
    verifyToken: async () => claims,
    importProcessor: defaultImportProcessor,
    graphClient: graph(),
  });
}

async function request(
  claims: EntraClaims,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("Authorization", "Bearer test-token");
  headers.set("X-Graph-Access-Token", "graph-token");
  if (init.body) {
    headers.set("Content-Type", "application/json");
  }

  return appFor(claims).request(path, { ...init, headers }, env);
}

async function runJob(claims: EntraClaims): Promise<Job> {
  const created = await request(claims, "/api/v1/imports", {
    method: "POST",
    body: JSON.stringify({ includeShared: false }),
  });
  expect(created.status).toBe(201);
  let job = ((await created.json()) as { job: Job }).job;
  let cursor = job.cursor;

  for (let tick = 0; tick < 10; tick += 1) {
    const response = await request(claims, `/api/v1/imports/${job.id}/tick`, {
      method: "POST",
      body: JSON.stringify(cursor ? { cursor } : {}),
    });
    expect(response.status).toBe(200);
    job = (await response.json()) as Job;

    if (job.status !== "running") {
      return job;
    }

    cursor = job.cursor;
  }

  throw new Error("import job did not finish");
}

describe("Graph content import through the API", () => {
  it("imports once and skips everything on a repeat job", async () => {
    const claims = identity();
    const first = await runJob(claims);

    expect(first).toMatchObject({
      status: "completed",
      counts: { lists: 1, tasks: 1 },
    });
    expect(first.summary).toMatchObject({
      lists: 1,
      tasks: 1,
      sharedCopies: 0,
    });
    if (!first.summary) {
      throw new Error("missing summary");
    }
    expect(first.summary.warnings).toEqual([]);

    const second = await runJob(claims);
    expect(second).toMatchObject({
      status: "completed",
      counts: { lists: 0, tasks: 0, skipped: 1 },
    });
    expect(second.summary).toMatchObject({ lists: 0, tasks: 0 });

    const total = await env.DB.prepare(
      `SELECT COUNT(*) AS total FROM tasks t
       JOIN lists l ON l.id = t.list_id
       JOIN users u ON u.id = l.owner_user_id
       WHERE u.email = ?`,
    )
      .bind(claims.email)
      .first<{ total: number }>();
    expect(total).toEqual({ total: 1 });
  });
});
