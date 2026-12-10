import type { ImportCounts, ImportJobStatus } from "../../shared/imports";
import type { GraphClient } from "./graph";
import { createGraphImportProcessor } from "./graph-import";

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
  bucket?: R2Bucket;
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

export const defaultImportProcessor: ImportProcessor = createGraphImportProcessor();
