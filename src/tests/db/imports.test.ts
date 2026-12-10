import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { EntraClaims } from "../../worker/auth/types";
import { ensureUser } from "../../worker/auth/users";
import type { GraphClient } from "../../worker/imports/graph";
import type { ImportProcessor } from "../../worker/imports/processor";
import {
  cancelImport,
  getImportJob,
  listImportJobs,
  pruneImportJobs,
  startImport,
  tickImport,
} from "../../worker/imports/service";

function claims(overrides: Partial<EntraClaims> = {}): EntraClaims {
  return {
    oid: crypto.randomUUID(),
    tid: crypto.randomUUID(),
    name: "Import User",
    preferred_username: "import@example.com",
    email: "import@example.com",
    ...overrides,
  };
}

async function user(overrides: Partial<EntraClaims> = {}) {
  return (await ensureUser(env.DB, claims(overrides))).user;
}

const graph: GraphClient = {
  get: async () => ({ status: "error", message: "not used" }),
};

function jwt(expSeconds: number): string {
  return `header.${btoa(JSON.stringify({ exp: expSeconds })).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}.signature`;
}

const runningProcessor: ImportProcessor = async ({ job }) => ({
  status: "running",
  phase: "tasks",
  cursor: "cursor-2",
  counts: { ...job.counts, lists: 1 },
});

const completedProcessor: ImportProcessor = async ({ job, cursor }) => ({
  status: "completed",
  phase: "completed",
  cursor: null,
  counts: { ...job.counts, tasks: 3 },
  summary: { lists: job.counts.lists ?? 0, tasks: 3, cursor },
});

describe("import job orchestration against real local D1", () => {
  it("allows one active job, lists/reads it, and cancels it", async () => {
    const owner = await user();
    const first = await startImport(env.DB, owner.id, false);
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }

    expect(await startImport(env.DB, owner.id, true)).toEqual({
      ok: false,
      reason: "conflict",
    });

    const list = await listImportJobs(env.DB, owner.id);
    expect(list.map((job) => job.id)).toEqual([first.job.id]);
    expect(await getImportJob(env.DB, owner.id, first.job.id)).toMatchObject({
      ok: true,
      job: { status: "running", phase: "lists", includeShared: false },
    });
    expect(await getImportJob(env.DB, "missing", owner.id)).toEqual({
      ok: false,
      reason: "not_found",
    });

    const outsider = await user({ email: "outsider@example.com" });
    expect(await getImportJob(env.DB, outsider.id, first.job.id)).toEqual({
      ok: false,
      reason: "not_found",
    });

    expect(await cancelImport(env.DB, owner.id, first.job.id)).toEqual({ ok: true });
    expect(await getImportJob(env.DB, owner.id, first.job.id)).toMatchObject({
      ok: true,
      job: { status: "cancelled" },
    });
    expect(await cancelImport(env.DB, owner.id, first.job.id)).toEqual({
      ok: false,
      reason: "conflict",
    });

    expect(await startImport(env.DB, owner.id, false)).toMatchObject({ ok: true });
  });

  it("persists running ticks and resumes to completion", async () => {
    const owner = await user();
    const started = await startImport(env.DB, owner.id, false);
    expect(started.ok).toBe(true);
    if (!started.ok) {
      return;
    }

    const token = jwt(Math.floor(Date.now() / 1000) + 3600);
    const first = await tickImport(
      env.DB,
      runningProcessor,
      graph,
      owner.id,
      started.job.id,
      token,
    );
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }
    expect(first.result).toMatchObject({
      status: "running",
      cursor: "cursor-2",
      counts: { lists: 1 },
      done: false,
    });

    const persisted = await getImportJob(env.DB, owner.id, started.job.id);
    expect(persisted).toMatchObject({
      ok: true,
      job: { status: "running", phase: "tasks", cursor: "cursor-2" },
    });

    const second = await tickImport(
      env.DB,
      completedProcessor,
      graph,
      owner.id,
      started.job.id,
      token,
      "cursor-2",
    );
    expect(second.ok).toBe(true);
    if (second.ok) {
      expect(second.result).toMatchObject({
        status: "completed",
        counts: { lists: 1, tasks: 3 },
        done: true,
      });
    }

    expect(await getImportJob(env.DB, owner.id, started.job.id)).toMatchObject({
      ok: true,
      job: {
        status: "completed",
        counts: { lists: 1, tasks: 3 },
        summary: { lists: 1, tasks: 3 },
      },
    });
    expect(
      await tickImport(env.DB, completedProcessor, graph, owner.id, started.job.id, token),
    ).toEqual({ ok: false, reason: "conflict" });
  });

  it("returns token_expired without invoking the processor", async () => {
    const owner = await user();
    const started = await startImport(env.DB, owner.id, false);
    expect(started.ok).toBe(true);
    if (!started.ok) {
      return;
    }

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
    const expired = jwt(Math.floor(Date.now() / 1000) - 60);
    const result = await tickImport(
      env.DB,
      processor,
      graph,
      owner.id,
      started.job.id,
      expired,
    );

    expect(result).toMatchObject({ ok: true, result: { status: "token_expired" } });
    expect(called).toBe(false);
    expect(await getImportJob(env.DB, owner.id, started.job.id)).toMatchObject({
      ok: true,
      job: { status: "paused", error: "token_expired" },
    });

    const token = jwt(Math.floor(Date.now() / 1000) + 3600);
    expect(
      await tickImport(env.DB, completedProcessor, graph, owner.id, started.job.id, token),
    ).toMatchObject({ ok: true, result: { status: "completed" } });
  });

  it("single-flights concurrent ticks", async () => {
    const owner = await user();
    const started = await startImport(env.DB, owner.id, false);
    expect(started.ok).toBe(true);
    if (!started.ok) {
      return;
    }

    let release: () => void = () => undefined;
    let startedResolve: () => void = () => undefined;
    const processorStarted = new Promise<void>((resolve) => {
      startedResolve = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const processor: ImportProcessor = async () => {
      startedResolve();
      await gate;
      return {
        status: "completed",
        phase: "completed",
        cursor: null,
        counts: {},
        summary: {},
      };
    };

    const token = jwt(Math.floor(Date.now() / 1000) + 3600);
    const first = tickImport(
      env.DB,
      processor,
      graph,
      owner.id,
      started.job.id,
      token,
    );
    await processorStarted;

    const second = await tickImport(
      env.DB,
      processor,
      graph,
      owner.id,
      started.job.id,
      token,
    );
    expect(second).toEqual({ ok: false, reason: "conflict" });

    release();
    expect(await first).toMatchObject({ ok: true, result: { status: "completed" } });
  });

  it("retains the latest ten finished jobs and drops jobs older than 30 days", async () => {
    const owner = await user();
    const old = new Date(Date.now() - 31 * 86_400_000).toISOString();

    for (let index = 0; index < 2; index += 1) {
      await env.DB.prepare(
        "INSERT INTO import_jobs (id, user_id, status, phase, started_at, updated_at) VALUES (?, ?, 'completed', 'completed', ?, ?)",
      )
        .bind(crypto.randomUUID(), owner.id, old, old)
        .run();
    }

    const recentStart = new Date().toISOString();
    for (let index = 0; index < 12; index += 1) {
      await env.DB.prepare(
        "INSERT INTO import_jobs (id, user_id, status, phase, started_at, updated_at) VALUES (?, ?, 'completed', 'completed', ?, ?)",
      )
        .bind(crypto.randomUUID(), owner.id, recentStart, recentStart)
        .run();
    }

    await pruneImportJobs(env.DB, owner.id);
    const remaining = await listImportJobs(env.DB, owner.id);
    expect(remaining).toHaveLength(10);
    expect(remaining.every((job) => job.startedAt > old)).toBe(true);
  });
});
