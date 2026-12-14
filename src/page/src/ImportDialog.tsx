import type { AccountInfo } from "@azure/msal-browser";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CloudDownload,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  cancelImportJob,
  fetchImportJobs,
  startImportJob,
  tickImportJob,
  type ImportCounts,
  type ImportJob,
  type ImportSummary,
  type ImportTick,
} from "./api/imports";
import { ApiError } from "./api/client";
import { adminConsentUrl, getApiToken, getGraphToken } from "./auth/msal";
import { useDialogFocus } from "./useDialogFocus";

type Step = "checking" | "intro" | "options" | "progress" | "summary";

type ImportDialogProps = {
  account: AccountInfo;
  token: string;
  onClose: () => void;
  onImported: () => void;
};

const skipLabels: Record<string, string> = {
  shared_list: "Shared list not selected",
  tombstoned_list: "Deleted locally",
  tombstoned_task: "Task deleted locally",
  mapped_task: "Already imported",
  tombstoned_step: "Step deleted locally",
  mapped_step: "Step already imported",
  tombstoned_linked_resource: "Link deleted locally",
  mapped_linked_resource: "Link already imported",
  invalid_linked_resource: "Link missing a URL",
  attachment_too_large: "Attachment over 25 MB",
  attachment_error: "Attachment could not be downloaded",
  attachment_limit: "Attachment limit reached",
  tombstoned_attachment: "Attachment deleted locally",
  mapped_attachment: "Attachment already imported",
};

const phaseLabels: Record<string, string> = {
  lists: "Reading your lists",
  tasks: "Importing lists and tasks",
  completed: "Finishing up",
};

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    const providerError = (error.details as { providerError?: unknown } | null)
      ?.providerError;

    return typeof providerError === "string" && providerError
      ? providerError
      : error.message;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return "The import could not be completed.";
}

function CountTile({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-sm border border-[#e1dfdd] bg-[#faf9f8] px-3 py-2 dark:border-[#3b3a39] dark:bg-[#252423]">
      <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#797775] dark:text-[#a19f9d]">
        {label}
      </p>
      <p className="mt-1 text-xl font-semibold">{value}</p>
    </div>
  );
}

export default function ImportDialog({
  account,
  token,
  onClose,
  onImported,
}: ImportDialogProps) {
  const [step, setStep] = useState<Step>("checking");
  const [includeShared, setIncludeShared] = useState(false);
  const [activeJob, setActiveJob] = useState<ImportJob | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [counts, setCounts] = useState<ImportCounts>({});
  const [phase, setPhase] = useState("lists");
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [waiting, setWaiting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [retryable, setRetryable] = useState(true);
  const dialogRef = useDialogFocus<HTMLDivElement>(onClose);
  const cancelledRef = useRef(false);
  const runningRef = useRef(false);
  const cursorRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;

    fetchImportJobs(token)
      .then((jobs) => {
        if (!active) {
          return;
        }

        const current = jobs.find(
          (job) => job.status === "running" || job.status === "paused",
        );

        setActiveJob(current ?? null);
        setStep("intro");
      })
      .catch(() => {
        if (active) {
          setStep("intro");
        }
      });

    return () => {
      active = false;
      cancelledRef.current = true;
      runningRef.current = false;
    };
  }, [token]);

  async function pause(seconds: number): Promise<void> {
    for (let elapsed = 0; elapsed < seconds * 1000; elapsed += 1000) {
      if (cancelledRef.current) {
        return;
      }

      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }

  async function runTicks(
    initial: ImportJob,
    startCursor?: string | null,
    existingGraphToken?: string,
  ): Promise<void> {
    if (runningRef.current) {
      return;
    }

    runningRef.current = true;
    cancelledRef.current = false;
    setRunning(true);
    setStep("progress");
    setError(null);
    setWaiting(null);
    setRetryable(true);
    setSummary(null);
    setJobId(initial.id);
    setCounts(initial.counts);
    setPhase(initial.phase);

    let cursor = startCursor === undefined ? initial.cursor : startCursor;
    cursorRef.current = cursor;
    let graphToken: string;
    let apiToken = token;

    try {
      graphToken = existingGraphToken ?? (await getGraphToken(account, true));
    } catch (authError) {
      runningRef.current = false;
      setRunning(false);
      setError(
        `${errorMessage(authError)} Microsoft may need approval for the Tasks.Read permission.`,
      );
      return;
    }

    try {
      while (!cancelledRef.current) {
        let tick: ImportTick;

        try {
          tick = await tickImportJob(apiToken, initial.id, graphToken, cursor);
        } catch (tickError) {
          if (tickError instanceof ApiError && tickError.status === 401) {
            apiToken = await getApiToken(account);
            continue;
          }

          if (
            tickError instanceof ApiError &&
            (tickError.status === 500 ||
              tickError.status === 404 ||
              tickError.status === 409)
          ) {
            setRetryable(false);
          }

          throw tickError;
        }

        setCounts(tick.counts);
        setPhase(tick.phase);

        if (tick.status === "running") {
          cursor = tick.cursor;
          cursorRef.current = cursor;
          continue;
        }

        if (tick.status === "paused") {
          setWaiting(
            `Microsoft asked us to slow down. Resuming in ${tick.retryAfterSeconds} seconds…`,
          );
          cursor = tick.cursor;
          cursorRef.current = cursor;
          await pause(tick.retryAfterSeconds);
          setWaiting(null);
          continue;
        }

        if (tick.status === "token_expired") {
          setWaiting("Renewing access to Microsoft To Do…");
          graphToken = await getGraphToken(account, true);
          setWaiting(null);
          cursor = tick.cursor;
          cursorRef.current = cursor;
          continue;
        }

        if (tick.status === "failed") {
          setRetryable(false);
          throw new Error(tick.error || "Microsoft To Do returned an error.");
        }

        setSummary(tick.summary);
        setCounts(tick.counts);
        setStep("summary");
        setRunning(false);
        runningRef.current = false;
        onImported();
        return;
      }
    } catch (runError) {
      setWaiting(null);

      if (!cancelledRef.current) {
        setError(errorMessage(runError));
      }
    } finally {
      runningRef.current = false;
      setRunning(false);
    }
  }

  function beginImport() {
    setError(null);
    setStep("progress");
    setWaiting("Connecting to Microsoft To Do…");
    setRunning(true);
    setRetryable(true);
    cancelledRef.current = false;
    cursorRef.current = null;

    (async () => {
      try {
        const graphToken = await getGraphToken(account, true);

        if (cancelledRef.current) {
          return;
        }

        const job = await startImportJob(token, includeShared);
        setWaiting(null);
        await runTicks(job, null, graphToken);
      } catch (startError) {
        if (cancelledRef.current) {
          return;
        }

        setWaiting(null);
        setRunning(false);
        setStep("options");
        setError(errorMessage(startError));
      }
    })();
  }

  async function resumeImport() {
    if (!activeJob) {
      return;
    }

    setJobId(activeJob.id);
    setCounts(activeJob.counts);
    setPhase(activeJob.phase);
    setStep("progress");
    await runTicks(activeJob, activeJob.cursor);
  }

  async function cancelImport() {
    cancelledRef.current = true;
    setWaiting(null);

    if (!jobId) {
      onClose();
      return;
    }

    try {
      await cancelImportJob(token, jobId);
    } catch {
      // The job may have completed between ticks; closing is still safe.
    }

    setStep("intro");
    setError("Import cancelled. You can start again at any time.");
    onImported();
  }

  const consentUrl = account.tenantId ? adminConsentUrl(account.tenantId) : null;
  const summaryCounts = summary ?? counts;
  const currentJobId = jobId;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1b1f1b]/40 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-title"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="max-h-[90dvh] w-full max-w-[600px] overflow-y-auto rounded-sm border border-[#e1dfdd] bg-white p-6 shadow-2xl dark:border-[#3b3a39] dark:bg-[#252423]"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#2564cf] dark:text-[#69a7ff]">
              Microsoft To Do
            </p>
            <h2 id="import-title" className="mt-1 text-2xl font-semibold tracking-tight">
              Import your lists
            </h2>
          </div>
          <button
            className="grid size-9 place-items-center rounded-sm text-[#605e5c] hover:bg-[#f3f2f1] dark:text-[#c8c6c4] dark:hover:bg-[#323130]"
            onClick={onClose}
            aria-label="Close import"
          >
            <X className="size-[18px]" aria-hidden="true" />
          </button>
        </div>

        {step === "checking" && (
          <p className="mt-8 flex items-center gap-2 text-sm text-[#797775] dark:text-[#c8c6c4]">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            Checking for an import in progress…
          </p>
        )}

        {step === "intro" && (
          <div className="mt-5">
            <div className="rounded-sm border border-[#c7dcfa] bg-[#eef5ff] p-4 text-sm leading-relaxed text-[#1d4f9f] dark:border-[#35598d] dark:bg-[#263b5e] dark:text-[#c7dcfa]">
              <p className="flex items-center gap-2 font-semibold">
                <CloudDownload className="size-[18px]" aria-hidden="true" />
                Bring your Microsoft To Do data with you
              </p>
              <p className="mt-2">
                Lists, tasks, steps, notes, dates, importance, links, attachments, and recurring
                patterns are copied into ToDo. Microsoft To Do is never changed.
              </p>
              <p className="mt-2 flex items-start gap-2 text-[13px]">
                <ShieldCheck className="mt-0.5 size-4 flex-none" aria-hidden="true" />
                ToDo asks Microsoft for read-only <strong>Tasks.Read</strong> access only while
                importing.
              </p>
            </div>

            <div className="mt-4 flex items-start gap-2 rounded-sm border border-[#f2d9a6] bg-[#fff7e6] p-3 text-[13px] leading-relaxed text-[#7a5a12] dark:border-[#6b5526] dark:bg-[#3a2f19] dark:text-[#f2d9a6]">
              <AlertTriangle className="mt-0.5 size-4 flex-none" aria-hidden="true" />
              <span>
                This is a time-limited capability. Microsoft plans to retire the To Do API; after
                that date, importing or re-importing will stop working.
              </span>
            </div>

            {activeJob && (
              <div className="mt-4 rounded-sm border border-[#e1dfdd] p-3 text-sm dark:border-[#3b3a39]">
                <p className="font-semibold">An import is already in progress</p>
                <p className="mt-1 text-[13px] text-[#797775] dark:text-[#a19f9d]">
                  {activeJob.counts.lists ?? 0} lists and {activeJob.counts.tasks ?? 0} tasks so far.
                  Resume from where it stopped.
                </p>
                <button
                  className="mt-3 flex min-h-10 w-full items-center justify-center gap-2 rounded-sm bg-[#2564cf] px-4 text-sm font-semibold text-white hover:bg-[#1d4f9f]"
                  onClick={() => {
                    resumeImport().catch((resumeError) =>
                      setError(errorMessage(resumeError)),
                    );
                  }}
                >
                  <RefreshCw className="size-4" aria-hidden="true" />
                  Resume import
                </button>
              </div>
            )}

            {!activeJob && (
              <button
                className="mt-5 flex min-h-11 w-full items-center justify-center gap-2 rounded-sm bg-[#2564cf] px-4 text-sm font-semibold text-white hover:bg-[#1d4f9f]"
                onClick={() => {
                  setError(null);
                  setStep("options");
                }}
              >
                Continue
                <ArrowRight className="size-4" aria-hidden="true" />
              </button>
            )}

            {error && <p className="mt-4 text-sm text-[#a65349]">{error}</p>}
          </div>
        )}

        {step === "options" && (
          <div className="mt-5">
            <p className="text-sm leading-relaxed text-[#605e5c] dark:text-[#c8c6c4]">
              Your own lists are always imported. Lists that other people shared with you can be
              copied as independent personal lists.
            </p>

            <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-sm border border-[#e1dfdd] p-3 dark:border-[#3b3a39]">
              <input
                type="checkbox"
                className="mt-1 size-4 accent-[#2564cf]"
                checked={includeShared}
                onChange={(event) => setIncludeShared(event.target.checked)}
              />
              <span>
                <span className="flex items-center gap-2 text-sm font-semibold">
                  <Users className="size-4" aria-hidden="true" />
                  Include lists shared with me
                </span>
                <span className="mt-1 block text-[13px] text-[#797775] dark:text-[#a19f9d]">
                  These become copies you own. Members, roles, and sharing are not recreated.
                </span>
              </span>
            </label>

            {includeShared && (
              <div className="mt-3 flex items-start gap-2 rounded-sm border border-[#f2d9a6] bg-[#fff7e6] p-3 text-[13px] leading-relaxed text-[#7a5a12] dark:border-[#6b5526] dark:bg-[#3a2f19] dark:text-[#f2d9a6]">
                <AlertTriangle className="mt-0.5 size-4 flex-none" aria-hidden="true" />
                <span>
                  Shared lists will be private copies. Other members will not see your copy, and
                  changes will not sync back to Microsoft To Do.
                </span>
              </div>
            )}

            <div className="mt-5 flex gap-3">
              <button
                className="min-h-11 flex-1 rounded-sm border border-[#d2d0ce] px-4 text-sm font-semibold hover:bg-[#f3f2f1] dark:border-[#484644] dark:hover:bg-[#323130]"
                onClick={() => setStep("intro")}
              >
                Back
              </button>
              <button
                className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-sm bg-[#2564cf] px-4 text-sm font-semibold text-white hover:bg-[#1d4f9f] disabled:cursor-wait disabled:opacity-70"
                onClick={beginImport}
                disabled={running}
              >
                {running ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <CloudDownload className="size-4" aria-hidden="true" />
                )}
                Start import
              </button>
            </div>

            {error && <p className="mt-4 text-sm text-[#a65349]">{error}</p>}
          </div>
        )}

        {step === "progress" && (
          <div className="mt-5" aria-live="polite">
            <p className="flex items-center gap-2 text-sm font-semibold">
              {running ? (
                <Loader2 className="size-4 animate-spin text-[#2564cf]" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="size-4 text-[#107c10]" aria-hidden="true" />
              )}
              {waiting ?? phaseLabels[phase] ?? "Importing"}
            </p>

            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <CountTile label="Lists" value={summaryCounts.lists ?? 0} />
              <CountTile label="Tasks" value={summaryCounts.tasks ?? 0} />
              <CountTile label="Steps" value={summaryCounts.steps ?? 0} />
              <CountTile label="Attachments" value={summaryCounts.attachments ?? 0} />
            </div>

            <p className="mt-4 text-[13px] leading-relaxed text-[#797775] dark:text-[#a19f9d]">
              Keep this tab open while the import runs. If you close it, the progress is saved and
              you can resume from this screen later.
            </p>

            {error && (
              <div className="mt-4 rounded-sm border border-[#e8b4ae] bg-[#fdf3f2] p-3 text-sm text-[#a65349] dark:border-[#6b302b] dark:bg-[#3a211f] dark:text-[#f3b1a9]">
                <p>{error}</p>
                {consentUrl && (
                  <a className="mt-1 inline-block font-semibold underline" href={consentUrl}>
                    Ask an administrator to approve access
                  </a>
                )}
              </div>
            )}

            <div className="mt-5 flex gap-3">
              {running ? (
                <button
                  className="min-h-11 flex-1 rounded-sm border border-[#d2d0ce] px-4 text-sm font-semibold hover:bg-[#f3f2f1] dark:border-[#484644] dark:hover:bg-[#323130]"
                  onClick={() => {
                    cancelImport().catch(() => undefined);
                  }}
                >
                  Cancel import
                </button>
              ) : retryable ? (
                <button
                  className="min-h-11 flex-1 rounded-sm bg-[#2564cf] px-4 text-sm font-semibold text-white hover:bg-[#1d4f9f]"
                  onClick={() => {
                    if (currentJobId) {
                      setStep("progress");
                      setError(null);
                      const active = {
                        id: currentJobId,
                        status: activeJob?.status ?? ("paused" as const),
                        includeShared: activeJob?.includeShared ?? includeShared,
                        phase,
                        cursor: cursorRef.current,
                        counts,
                        summary: null,
                        error: null,
                        startedAt: activeJob?.startedAt ?? "",
                        updatedAt: activeJob?.updatedAt ?? "",
                        completedAt: null,
                      };
                      runTicks(active, cursorRef.current).catch((runError) =>
                        setError(errorMessage(runError)),
                      );
                    }
                  }}
                >
                  Retry
                </button>
              ) : (
                <button
                  className="min-h-11 flex-1 rounded-sm border border-[#d2d0ce] px-4 text-sm font-semibold hover:bg-[#f3f2f1] dark:border-[#484644] dark:hover:bg-[#323130]"
                  onClick={onClose}
                >
                  Close
                </button>
              )}
            </div>
          </div>
        )}

        {step === "summary" && summary && (
          <div className="mt-5" aria-live="polite">
            <p className="flex items-center gap-2 text-sm font-semibold text-[#107c10]">
              <CheckCircle2 className="size-[18px]" aria-hidden="true" />
              Import complete
            </p>

            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <CountTile label="Lists" value={summary.lists ?? 0} />
              <CountTile label="Tasks" value={summary.tasks ?? 0} />
              <CountTile label="Steps" value={summary.steps ?? 0} />
              <CountTile label="Links" value={summary.linkedResources ?? 0} />
              <CountTile label="Attachments" value={summary.attachments ?? 0} />
              <CountTile label="Recurrences" value={summary.recurrences ?? 0} />
              <CountTile label="Skipped" value={summary.skipped ?? 0} />
              <CountTile label="Errors" value={summary.failed ?? 0} />
            </div>

            {summary.warnings && summary.warnings.length > 0 && (
              <div className="mt-4 space-y-2">
                {summary.warnings.map((message) => (
                  <p
                    key={message}
                    className="flex items-start gap-2 rounded-sm border border-[#f2d9a6] bg-[#fff7e6] p-3 text-[13px] text-[#7a5a12] dark:border-[#6b5526] dark:bg-[#3a2f19] dark:text-[#f2d9a6]"
                  >
                    <AlertTriangle className="mt-0.5 size-4 flex-none" aria-hidden="true" />
                    {message}
                  </p>
                ))}
              </div>
            )}

            {(summary.recurrenceUnsupported ?? 0) > 0 && (
              <p className="mt-3 text-[13px] text-[#797775] dark:text-[#a19f9d]">
                {summary.recurrenceUnsupported} recurring task
                {summary.recurrenceUnsupported === 1 ? "" : "s"} could not be normalized. The
                original pattern was kept so those tasks can be fixed later.
              </p>
            )}

            {summary.skippedByReason && Object.keys(summary.skippedByReason).length > 0 && (
              <div className="mt-4 rounded-sm border border-[#e1dfdd] p-3 dark:border-[#3b3a39]">
                <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#797775] dark:text-[#a19f9d]">
                  What was skipped
                </p>
                <ul className="mt-2 space-y-1 text-[13px]">
                  {Object.entries(summary.skippedByReason).map(([reason, count]) => (
                    <li key={reason} className="flex justify-between gap-3">
                      <span>{skipLabels[reason] ?? reason.replaceAll("_", " ")}</span>
                      <span className="font-semibold">{count}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {summary.errors && summary.errors.length > 0 && (
              <div className="mt-3 rounded-sm border border-[#e8b4ae] bg-[#fdf3f2] p-3 text-[13px] text-[#a65349] dark:border-[#6b302b] dark:bg-[#3a211f] dark:text-[#f3b1a9]">
                <p className="font-semibold">Items that could not be imported</p>
                <ul className="mt-2 space-y-1">
                  {summary.errors.slice(0, 5).map((item) => (
                    <li key={`${item.entity}:${item.graphId}`}>
                      {item.entity} · {item.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="mt-4 flex items-start gap-2 rounded-sm border border-[#f2d9a6] bg-[#fff7e6] p-3 text-[13px] leading-relaxed text-[#7a5a12] dark:border-[#6b5526] dark:bg-[#3a2f19] dark:text-[#f2d9a6]">
              <AlertTriangle className="mt-0.5 size-4 flex-none" aria-hidden="true" />
              <span>
                Microsoft will retire the To Do API on an unannounced date. Re-importing after that
                will stop working, so keep this data in ToDo.
              </span>
            </div>

            <button
              className="mt-5 min-h-11 w-full rounded-sm bg-[#2564cf] px-4 text-sm font-semibold text-white hover:bg-[#1d4f9f]"
              onClick={onClose}
            >
              Done
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
