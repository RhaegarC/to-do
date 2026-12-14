import { AlertTriangle, Loader2, RotateCcw, Trash2, X } from "lucide-react";
import type { ApiStep, ApiTask } from "./api/tasks";
import type { OfflineMutation } from "../../shared/offline";
import { useDialogFocus } from "./useDialogFocus";

export type OfflineConflict = {
  mutation: OfflineMutation;
  task: ApiTask | null;
  step: ApiStep | null;
  serverVersion: number | null;
  localDraft: Record<string, unknown>;
  listId: string;
};

type ConflictDialogProps = {
  conflict: OfflineConflict;
  busy: boolean;
  onReapply: () => void;
  onDiscard: () => void;
  onClose: () => void;
};

const fieldLabels: Record<string, string> = {
  title: "Title",
  notes: "Notes",
  dueAt: "Due",
  dueTimeZone: "Time zone",
  startAt: "Start",
  reminderAt: "Reminder",
  importance: "Importance",
  sortKey: "Position",
  isCompleted: "Step completed",
  completed: "Completed",
  recurrence: "Recurrence",
};

function display(value: unknown): string {
  if (value === null || value === undefined || value === "") {
    return "—";
  }

  if (typeof value === "boolean") {
    return value ? "Yes" : "No";
  }

  if (typeof value === "object") {
    return JSON.stringify(value);
  }

  return String(value);
}

function ServerTask({ task, step }: { task: ApiTask | null; step: ApiStep | null }) {
  if (!task) {
    return (
      <div className="rounded-sm border border-[#e1dfdd] p-3 text-sm text-[#797775] dark:border-[#3b3a39] dark:text-[#a19f9d]">
        The server copy is no longer available. Discard the saved change.
      </div>
    );
  }

  if (step && !task.steps.some((entry) => entry.id === step.id)) {
    return (
      <div className="rounded-sm border border-[#e1dfdd] p-3 text-sm text-[#797775] dark:border-[#3b3a39] dark:text-[#a19f9d]">
        This step no longer exists on the server. Discard the saved change.
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-sm border border-[#e1dfdd] p-3 text-sm dark:border-[#3b3a39]">
      <p className="font-semibold">{step ? step.title : task.title}</p>
      {!step && task.notes && (
        <p className="whitespace-pre-wrap text-[13px] text-[#605e5c] dark:text-[#c8c6c4]">
          {task.notes}
        </p>
      )}
      {step ? (
        <p className="text-[13px] text-[#605e5c] dark:text-[#c8c6c4]">
          Completed: {step.isCompleted ? "Yes" : "No"} · Version {step.version}
        </p>
      ) : (
        <dl className="grid grid-cols-[88px_1fr] gap-x-2 gap-y-1 text-[13px]">
          <dt className="text-[#797775] dark:text-[#a19f9d]">Due</dt>
          <dd>{display(task.dueAt)}</dd>
          <dt className="text-[#797775] dark:text-[#a19f9d]">Importance</dt>
          <dd className="capitalize">{task.importance}</dd>
          <dt className="text-[#797775] dark:text-[#a19f9d]">Completed</dt>
          <dd>{task.completedAt ? "Yes" : "No"}</dd>
          <dt className="text-[#797775] dark:text-[#a19f9d]">Version</dt>
          <dd>{task.version}</dd>
        </dl>
      )}
    </div>
  );
}

export default function ConflictDialog({
  conflict,
  busy,
  onReapply,
  onDiscard,
  onClose,
}: ConflictDialogProps) {
  const dialogRef = useDialogFocus<HTMLDivElement>(onClose);
  const entries = Object.entries(conflict.localDraft);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1b1f1b]/40 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="conflict-title"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="max-h-[90dvh] w-full max-w-[720px] overflow-y-auto rounded-sm border border-[#e1dfdd] bg-white p-6 shadow-2xl dark:border-[#3b3a39] dark:bg-[#252423]"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.1em] text-[#a65349]">
              <AlertTriangle className="size-4" aria-hidden="true" />
              Conflict
            </p>
            <h2 id="conflict-title" className="mt-1 text-2xl font-semibold tracking-tight">
              Review a saved change
            </h2>
            <p className="mt-2 text-sm text-[#605e5c] dark:text-[#c8c6c4]">
              This change was made offline while the task changed on another device. The server
              state wins; choose whether to apply your draft on top of it.
            </p>
          </div>
          <button
            className="grid size-9 place-items-center rounded-sm text-[#605e5c] hover:bg-[#f3f2f1] dark:text-[#c8c6c4] dark:hover:bg-[#323130]"
            onClick={onClose}
            aria-label="Close conflict review"
          >
            <X className="size-[18px]" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <section>
            <h3 className="mb-2 text-[10px] font-bold uppercase tracking-[0.08em] text-[#797775] dark:text-[#a19f9d]">
              Server state
            </h3>
            <ServerTask task={conflict.task} step={conflict.step} />
          </section>

          <section>
            <h3 className="mb-2 text-[10px] font-bold uppercase tracking-[0.08em] text-[#797775] dark:text-[#a19f9d]">
              Your offline draft
            </h3>
            <div className="rounded-sm border border-[#c7dcfa] bg-[#eef5ff] p-3 text-sm dark:border-[#35598d] dark:bg-[#263b5e]">
              {entries.length === 0 ? (
                <p className="text-[#605e5c] dark:text-[#c8c6c4]">No field changes to show.</p>
              ) : (
                <dl className="grid grid-cols-[110px_1fr] gap-x-2 gap-y-1">
                  {entries.map(([key, value]) => (
                    <div key={key} className="contents">
                      <dt className="text-[#797775] dark:text-[#a9c9f7]">
                        {fieldLabels[key] ?? key}
                      </dt>
                      <dd className="break-words">{display(value)}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          </section>
        </div>

        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            className="flex min-h-11 items-center justify-center gap-2 rounded-sm border border-[#d2d0ce] px-4 text-sm font-semibold hover:bg-[#f3f2f1] disabled:opacity-60 dark:border-[#484644] dark:hover:bg-[#323130]"
            onClick={onDiscard}
            disabled={busy}
          >
            <Trash2 className="size-4" aria-hidden="true" />
            Discard draft
          </button>
          <button
            className="flex min-h-11 items-center justify-center gap-2 rounded-sm bg-[#2564cf] px-4 text-sm font-semibold text-white hover:bg-[#1d4f9f] disabled:opacity-60"
            onClick={onReapply}
            disabled={busy || conflict.serverVersion === null || !conflict.task}
          >
            {busy ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <RotateCcw className="size-4" aria-hidden="true" />
            )}
            Re-apply on server version
          </button>
        </div>
      </div>
    </div>
  );
}
