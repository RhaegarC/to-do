import type { ImportCounts, ImportJobStatus } from "../../shared/imports";
import type { GraphClient } from "./graph";

export type ImportJobRecord = {
  id: string;
  userId: string;
  status: ImportJobStatus;
  includeShared: boolean;
  phase: string;
  cursor: string | null;
  counts: ImportCounts;
  summary: Record<string, unknown> | null;
  error: string | null;
  startedAt: string;
  updatedAt: string;
  completedAt: string | null;
};

export type ImportProcessorContext = {
  db: D1Database;
  job: ImportJobRecord;
  graph: GraphClient;
  graphToken: string;
  cursor: string | null;
};

export type TickOutcome =
  | {
      status: "running";
      phase: string;
      cursor: string | null;
      counts: ImportCounts;
    }
  | {
      status: "completed";
      phase: string;
      cursor: string | null;
      counts: ImportCounts;
      summary: Record<string, unknown>;
    }
  | {
      status: "paused";
      reason: string;
      retryAfterSeconds: number;
      phase: string;
      cursor: string | null;
      counts: ImportCounts;
    }
  | {
      status: "token_expired";
      phase: string;
      cursor: string | null;
      counts: ImportCounts;
    }
  | {
      status: "failed";
      phase: string;
      cursor: string | null;
      counts: ImportCounts;
      error: string;
    };

export type ImportProcessor = (context: ImportProcessorContext) => Promise<TickOutcome>;

/**
 * Feature 16 owns the safe loop; feature 17 replaces this processor with the
 * full list/task/step mapping. This bounded Graph probe keeps the orchestration
 * path real without deciding any content mapping here.
 */
export const defaultImportProcessor: ImportProcessor = async ({
  graph,
  graphToken,
  job,
}) => {
  const result = await graph.get<{ value?: unknown[] }>(
    graphToken,
    "/me/todo/lists?$top=50",
  );

  if (result.status === "unauthorized") {
    return {
      status: "token_expired",
      phase: job.phase,
      cursor: job.cursor,
      counts: job.counts,
    };
  }

  if (result.status === "throttled") {
    return {
      status: "paused",
      reason: "throttled",
      retryAfterSeconds: result.retryAfterSeconds,
      phase: job.phase,
      cursor: job.cursor,
      counts: job.counts,
    };
  }

  if (result.status === "error") {
    return {
      status: "failed",
      phase: job.phase,
      cursor: job.cursor,
      counts: job.counts,
      error: result.message,
    };
  }

  const counts = {
    ...job.counts,
    lists: (job.counts.lists ?? 0) + (result.data.value?.length ?? 0),
  };

  return {
    status: "completed",
    phase: "completed",
    cursor: null,
    counts,
    summary: {
      lists: counts.lists ?? 0,
      mapping: "feature_17",
    },
  };
};
