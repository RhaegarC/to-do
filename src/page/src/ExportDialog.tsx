import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileJson,
  Loader2,
  Users,
  X,
} from "lucide-react";
import { useState } from "react";
import type { ApiList } from "./api/lists";
import {
  downloadExportAttachment,
  fetchExport,
  type ExportAttachmentLink,
  type ExportDownload,
} from "./api/export";
import { ApiError } from "./api/client";
import { useDialogFocus } from "./useDialogFocus";

type ExportDialogProps = {
  token: string;
  lists: ApiList[];
  onClose: () => void;
};

function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : "The export could not be created.";
}

function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function ExportDialog({ token, lists, onClose }: ExportDialogProps) {
  const [status, setStatus] = useState<"intro" | "working" | "done">("intro");
  const [result, setResult] = useState<ExportDownload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const dialogRef = useDialogFocus<HTMLDivElement>(onClose);
  const sharedLists = lists.filter((list) => list.memberCount > 1);

  async function createExport() {
    setStatus("working");
    setError(null);

    try {
      const data = await fetchExport(token);
      saveBlob(
        new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
        `todo-export-${data.exportedAt.slice(0, 10)}.json`,
      );
      setResult(data);
      setStatus("done");
    } catch (exportError) {
      setError(errorMessage(exportError));
      setStatus("intro");
    }
  }

  async function downloadAttachment(link: ExportAttachmentLink) {
    setDownloadingId(link.attachmentId);
    setError(null);

    try {
      const blob = await downloadExportAttachment(token, link);
      saveBlob(blob, link.fileName);
    } catch (downloadError) {
      setError(errorMessage(downloadError));
    } finally {
      setDownloadingId(null);
    }
  }

  const taskCount = result
    ? result.lists.reduce((total, list) => total + list.tasks.length, 0)
    : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1b1f1b]/40 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-title"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="max-h-[90dvh] w-full max-w-[620px] overflow-y-auto rounded-sm border border-[#e1dfdd] bg-white p-6 shadow-2xl dark:border-[#3b3a39] dark:bg-[#252423]"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#2564cf] dark:text-[#69a7ff]">
              Your data
            </p>
            <h2 id="export-title" className="mt-1 text-2xl font-semibold tracking-tight">
              Export ToDo data
            </h2>
          </div>
          <button
            className="grid size-9 place-items-center rounded-sm text-[#605e5c] hover:bg-[#f3f2f1] dark:text-[#c8c6c4] dark:hover:bg-[#323130]"
            onClick={onClose}
            aria-label="Close export"
          >
            <X className="size-[18px]" aria-hidden="true" />
          </button>
        </div>

        {status === "intro" && (
          <div className="mt-5">
            <p className="text-sm leading-relaxed text-[#605e5c] dark:text-[#c8c6c4]">
              This creates a JSON file containing your profile, settings, every list you can access,
              tasks, steps, linked resources, recurrence, and attachment metadata. Attachment
              downloads are separate links that expire after 15 minutes.
            </p>

            <div className="mt-4 flex items-start gap-2 rounded-sm border border-[#f2d9a6] bg-[#fff7e6] p-3 text-[13px] leading-relaxed text-[#7a5a12] dark:border-[#6b5526] dark:bg-[#3a2f19] dark:text-[#f2d9a6]">
              <AlertTriangle className="mt-0.5 size-4 flex-none" aria-hidden="true" />
              <span>
                <strong>Shared content is included.</strong>{" "}
                {sharedLists.length
                  ? `This export includes tasks from ${sharedLists.length} shared ${
                      sharedLists.length === 1 ? "list" : "lists"
                    }: ${sharedLists.map((list) => list.name).join(", ")}.`
                  : "You have no shared lists."}{" "}
                Only export data you are authorized to use.
              </span>
            </div>

            <p className="mt-3 flex items-start gap-2 text-[13px] text-[#797775] dark:text-[#a19f9d]">
              <Users className="mt-0.5 size-4 flex-none" aria-hidden="true" />
              One export per hour. No ZIP or bulk archive is created.
            </p>

            <button
              className="mt-5 flex min-h-11 w-full items-center justify-center gap-2 rounded-sm bg-[#2564cf] px-4 text-sm font-semibold text-white hover:bg-[#1d4f9f]"
              onClick={() => {
                void createExport();
              }}
            >
              <FileJson className="size-4" aria-hidden="true" />
              Export everything
            </button>

            {error && <p className="mt-4 text-sm text-[#a65349]">{error}</p>}
          </div>
        )}

        {status === "working" && (
          <p className="mt-8 flex items-center gap-2 text-sm text-[#797775] dark:text-[#c8c6c4]">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            Preparing your export…
          </p>
        )}

        {status === "done" && result && (
          <div className="mt-5">
            <p className="flex items-center gap-2 text-sm font-semibold text-[#107c10]">
              <CheckCircle2 className="size-[18px]" aria-hidden="true" />
              Export downloaded
            </p>
            <p className="mt-2 text-sm text-[#605e5c] dark:text-[#c8c6c4]">
              {result.lists.length} lists, {taskCount} tasks, and {result.attachmentManifest.length}{" "}
              attachment links.
            </p>

            {result.attachmentManifest.length > 0 && (
              <div className="mt-4 rounded-sm border border-[#e1dfdd] p-3 dark:border-[#3b3a39]">
                <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#797775] dark:text-[#a19f9d]">
                  Download attachments
                </p>
                <p className="mt-1 text-[11px] text-[#797775] dark:text-[#a19f9d]">
                  Links in the JSON expire at{" "}
                  {new Date(result.attachmentManifest[0]!.expiresAt).toLocaleTimeString()}.
                </p>
                <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto">
                  {result.attachmentManifest.map((link) => (
                    <li
                      key={link.attachmentId}
                      className="flex items-center gap-2 rounded-sm px-1 py-1 text-xs"
                    >
                      <span className="min-w-0 flex-1 truncate">{link.fileName}</span>
                      <span className="flex-none text-[10px] text-[#999c96]">
                        {formatBytes(link.sizeBytes)}
                      </span>
                      <button
                        className="grid size-7 flex-none place-items-center rounded-sm text-[#2564cf] hover:bg-[#e5efff] dark:text-[#69a7ff] dark:hover:bg-[#263b5e]"
                        onClick={() => {
                          void downloadAttachment(link);
                        }}
                        aria-label={`Download ${link.fileName}`}
                      >
                        {downloadingId === link.attachmentId ? (
                          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Download className="size-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {error && <p className="mt-3 text-sm text-[#a65349]">{error}</p>}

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
