import { apiRequest } from "./client";

export type ImportStatus =
  | "running"
  | "paused"
  | "completed"
  | "failed"
  | "cancelled";

export type ImportCounts = Record<string, number>;

export type ImportJob = {
  id: string;
  status: ImportStatus;
  includeShared: boolean;
  phase: string;
  cursor: string | null;
  counts: ImportCounts;
  summary: ImportSummary | null;
  error: string | null;
  startedAt: string;
  updatedAt: string;
  completedAt: string | null;
};

export type ImportSummary = {
  lists?: number;
  tasks?: number;
  steps?: number;
  linkedResources?: number;
  attachments?: number;
  recurrences?: number;
  recurrenceUnsupported?: number;
  skipped?: number;
  failed?: number;
  sharedCopies?: number;
  skippedByReason?: Record<string, number>;
  errors?: Array<{ entity: string; graphId: string; message: string }>;
  warnings?: string[];
};

export type ImportTick =
  | {
      status: "running";
      phase: string;
      cursor: string | null;
      counts: ImportCounts;
      done?: boolean;
    }
  | {
      status: "completed";
      phase: string;
      cursor: null;
      counts: ImportCounts;
      summary: ImportSummary;
      done?: boolean;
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

export async function fetchImportJobs(token: string): Promise<ImportJob[]> {
  const body = await apiRequest<{ jobs: ImportJob[] }>("/api/v1/imports", token);

  return body.jobs;
}

export async function startImportJob(
  token: string,
  includeShared: boolean,
): Promise<ImportJob> {
  const body = await apiRequest<{ job: ImportJob }>("/api/v1/imports", token, {
    method: "POST",
    body: JSON.stringify({ includeShared }),
  });

  return body.job;
}

export async function tickImportJob(
  token: string,
  jobId: string,
  graphToken: string,
  cursor: string | null,
): Promise<ImportTick> {
  return apiRequest<ImportTick>(
    `/api/v1/imports/${encodeURIComponent(jobId)}/tick`,
    token,
    {
      method: "POST",
      headers: { "X-Graph-Access-Token": graphToken },
      body: JSON.stringify(cursor ? { cursor } : {}),
    },
  );
}

export async function cancelImportJob(token: string, jobId: string): Promise<void> {
  await apiRequest<void>(`/api/v1/imports/${encodeURIComponent(jobId)}/cancel`, token, {
    method: "POST",
  });
}
