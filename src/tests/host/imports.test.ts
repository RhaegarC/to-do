import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { EntraClaims } from "../../worker/auth/types";
import { createApp, type AppOptions } from "../../worker/app";
import type { ImportProcessor } from "../../worker/imports/processor";

type Job = {
  id: string;
  status: string;
  phase: string;
  cursor: string | null;
  counts: Record<string, number>;
};

function identity(overrides: Partial<EntraClaims> = {}): EntraClaims {
  return {
    oid: crypto.randomUUID(),
    tid: crypto.randomUUID(),
    name: "Import Host User",
    preferred_username: "import-host@example.com",
    email: "import-host@example.com",
    ...overrides,
  };
}

function appFor(claims: EntraClaims, processor?: ImportProcessor) {
  const options: AppOptions = { verifyToken: async () => claims };
  if (processor) {
    options.importProcessor = processor;
  }

  return createApp(options);
}

async function request(
  claims: EntraClaims,
  path: string,
  init: RequestInit = {},
  processor?: ImportProcessor,
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("Authorization", "Bearer test-token");
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  return appFor(claims, processor).request(path, { ...init, headers }, env);
}

function jwt(expSeconds: number): string {
  return `header.${btoa(JSON.stringify({ exp: expSeconds })).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}.signature`;
}

describe("import job API", () => {
  it("starts one job, resumes via ticks, lists, reads, and cancels", async () => {
    const owner = identity();
    let call = 0;
    const processor: ImportProcessor = async ({ job }) => {
      call += 1;
      if (call === 1) {
        return {
          status: "running",
          phase: "tasks",
          cursor: "cursor-2",
          counts: { ...job.counts, lists: 2 },
        };
      }

      return {
        status: "completed",
        phase: "completed",
        cursor: null,
        counts: { ...job.counts, tasks: 4 },
        summary: { lists: 2, tasks: 4 },
      };
    };

    const created = await request(
      owner,
      "/api/v1/imports",
      { method: "POST", body: JSON.stringify({ includeShared: false }) },
      processor,
    );
    const createdBody = (await created.json()) as { job: Job };
    expect(created.status).toBe(201);
    expect(createdBody.job).toMatchObject({
      status: "running",
      phase: "lists",
      counts: {},
    });

    const second = await request(
      owner,
      "/api/v1/imports",
      { method: "POST", body: JSON.stringify({}) },
      processor,
    );
    expect(second.status).toBe(409);

    const token = jwt(Math.floor(Date.now() / 1000) + 3600);
    const firstTick = await request(
      owner,
      `/api/v1/imports/${createdBody.job.id}/tick`,
      {
        method: "POST",
        headers: {
          "X-Graph-Access-Token": token,
        },
        body: "{}",
      },
      processor,
    );
    expect(firstTick.status).toBe(200);
    const firstBody = (await firstTick.json()) as Record<string, unknown>;
    expect(firstBody).toMatchObject({
      status: "running",
      cursor: "cursor-2",
      counts: { lists: 2 },
      done: false,
    });
    expect(JSON.stringify(firstBody)).not.toContain(token);

    const jobRead = await request(owner, `/api/v1/imports/${createdBody.job.id}`, {}, processor);
    expect(jobRead.status).toBe(200);
    expect(((await jobRead.json()) as { job: Job }).job).toMatchObject({
      status: "running",
      phase: "tasks",
      cursor: "cursor-2",
    });

    const secondTick = await request(
      owner,
      `/api/v1/imports/${createdBody.job.id}/tick`,
      {
        method: "POST",
        headers: { "X-Graph-Access-Token": token },
        body: JSON.stringify({ cursor: "cursor-2" }),
      },
      processor,
    );
    expect(secondTick.status).toBe(200);
    expect(await secondTick.json()).toMatchObject({
      status: "completed",
      counts: { lists: 2, tasks: 4 },
      done: true,
    });

    const list = await request(owner, "/api/v1/imports", {}, processor);
    expect(((await list.json()) as { jobs: Job[] }).jobs).toHaveLength(1);

    expect(
      (
        await request(owner, `/api/v1/imports/${createdBody.job.id}/cancel`, {
          method: "POST",
        }, processor)
      ).status,
    ).toBe(409);
  });

  it("cancels an active job and hides jobs from other users", async () => {
    const owner = identity();
    const outsider = identity({ email: "outsider@example.com" });
    const processor: ImportProcessor = async () => ({
      status: "running",
      phase: "tasks",
      cursor: "c",
      counts: {},
    });

    const created = await request(
      owner,
      "/api/v1/imports",
      { method: "POST", body: JSON.stringify({}) },
      processor,
    );
    const body = (await created.json()) as { job: Job };

    expect(
      (await request(outsider, `/api/v1/imports/${body.job.id}`, {}, processor)).status,
    ).toBe(404);
    expect(
      (
        await request(outsider, `/api/v1/imports/${body.job.id}/tick`, {
          method: "POST",
          headers: { "X-Graph-Access-Token": "opaque" },
          body: "{}",
        }, processor)
      ).status,
    ).toBe(404);

    expect(
      (
        await request(owner, `/api/v1/imports/${body.job.id}/cancel`, {
          method: "POST",
        }, processor)
      ).status,
    ).toBe(204);
    expect(
      (await request(owner, `/api/v1/imports/${body.job.id}`, {}, processor)).status,
    ).toBe(200);
  });

  it("returns token_expired without calling the processor", async () => {
    const owner = identity();
    let called = false;
    const processor: ImportProcessor = async () => {
      called = true;
      return {
        status: "completed",
        phase: "completed",
        cursor: null,
        counts: {},
        summary: {},
      };
    };

    const created = await request(
      owner,
      "/api/v1/imports",
      { method: "POST", body: JSON.stringify({}) },
      processor,
    );
    const body = (await created.json()) as { job: Job };
    const expired = jwt(Math.floor(Date.now() / 1000) - 10);

    const tick = await request(
      owner,
      `/api/v1/imports/${body.job.id}/tick`,
      {
        method: "POST",
        headers: { "X-Graph-Access-Token": expired },
        body: "{}",
      },
      processor,
    );

    expect(tick.status).toBe(200);
    expect(await tick.json()).toMatchObject({ status: "token_expired" });
    expect(called).toBe(false);
  });

  it("requires authentication and the Graph token header", async () => {
    const anonymous = await createApp().request(
      "/api/v1/imports",
      { method: "POST", body: "{}" },
      env,
    );
    expect(anonymous.status).toBe(401);

    const owner = identity();
    const created = await request(owner, "/api/v1/imports", {
      method: "POST",
      body: JSON.stringify({}),
    });
    const body = (await created.json()) as { job: Job };

    const missingToken = await request(owner, `/api/v1/imports/${body.job.id}/tick`, {
      method: "POST",
      body: "{}",
    });
    expect(missingToken.status).toBe(400);
  });
});
