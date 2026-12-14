import { Download, Loader2, Paperclip, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ApiError } from "./api/client";
import {
  deleteAttachment,
  downloadAttachment,
  fetchAttachments,
  uploadAttachment,
  type ApiAttachment,
} from "./api/attachments";

type AttachmentPaneProps = {
  taskId: string;
  token: string;
  canWrite: boolean;
  offline: boolean;
  uploadsDisabled?: boolean;
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : "The request could not be completed.";
}

export default function AttachmentPane({
  taskId,
  token,
  canWrite,
  offline,
  uploadsDisabled = false,
}: AttachmentPaneProps) {
  const [attachments, setAttachments] = useState<ApiAttachment[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;

    fetchAttachments(token, taskId)
      .then((next) => {
        if (active) {
          setAttachments(next);
        }
      })
      .catch((fetchError) => {
        if (active) {
          setError(errorMessage(fetchError));
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [taskId, token]);

  async function handleFiles(files: FileList | null) {
    const file = files?.[0];

    if (!file || offline || !canWrite) {
      return;
    }

    setUploading(true);
    setError(null);

    try {
      const uploaded = await uploadAttachment(token, taskId, file);
      setAttachments((current) => [...current, uploaded]);
    } catch (uploadError) {
      setError(errorMessage(uploadError));
    } finally {
      setUploading(false);
      if (inputRef.current) {
        inputRef.current.value = "";
      }
    }
  }

  async function handleDownload(attachment: ApiAttachment) {
    setError(null);

    try {
      const blob = await downloadAttachment(token, attachment);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = attachment.fileName;
      link.click();
      URL.revokeObjectURL(url);
    } catch (downloadError) {
      setError(errorMessage(downloadError));
    }
  }

  async function handleDelete(attachment: ApiAttachment) {
    setDeletingId(null);
    setError(null);

    try {
      await deleteAttachment(token, attachment.id);
      setAttachments((current) => current.filter((item) => item.id !== attachment.id));
    } catch (deleteError) {
      setError(errorMessage(deleteError));
    }
  }

  return (
    <section className="mt-3 rounded-sm border border-[#e7e9e4] bg-white p-4 shadow-sm dark:border-[#3b3a39] dark:bg-[#292929]">
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Paperclip className="size-4" aria-hidden="true" />
          Attachments
          {attachments.length > 0 && (
            <span className="text-[10px] font-normal text-[#797775]">
              {attachments.length}/5
            </span>
          )}
        </h3>
        {canWrite && !offline && (
          <>
            <input
              ref={inputRef}
              className="sr-only"
              type="file"
              onChange={(event) => {
                void handleFiles(event.target.files);
              }}
              disabled={uploading || uploadsDisabled}
              aria-label="Upload attachment"
            />
            <button
              className="flex min-h-8 items-center gap-1 rounded-sm bg-[#2564cf] px-2.5 text-[10px] font-semibold text-white disabled:opacity-60"
              onClick={() => inputRef.current?.click()}
              disabled={uploading || uploadsDisabled || attachments.length >= 5}
            >
              {uploading ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Paperclip className="size-3.5" aria-hidden="true" />
              )}
              {uploading ? "Uploading…" : "Add file"}
            </button>
          </>
        )}
      </div>

      {uploadsDisabled && (
        <p className="mt-2 text-[11px] text-[#7a5a12] dark:text-[#f2d9a6]">
          Uploads are temporarily paused.
        </p>
      )}

      {error && <p className="mt-2 text-[11px] text-[#a65349]">{error}</p>}

      {loading ? (
        <p className="mt-2 flex items-center gap-2 text-[11px] text-[#797775]">
          <Loader2 className="size-3 animate-spin" aria-hidden="true" />
          Loading files…
        </p>
      ) : attachments.length === 0 ? (
        <p className="mt-2 text-[11px] text-[#797775] dark:text-[#c8c6c4]">
          No attachments yet.
        </p>
      ) : (
        <ul className="mt-2 space-y-1">
          {attachments.map((attachment) => (
            <li
              key={attachment.id}
              className="flex items-center gap-2 rounded-sm px-1 py-1 text-xs hover:bg-[#f7f7f7] dark:hover:bg-[#323130]"
            >
              <Paperclip className="size-3.5 flex-none text-[#797775]" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{attachment.fileName}</span>
              <span className="flex-none text-[10px] text-[#999c96]">
                {formatBytes(attachment.sizeBytes)}
              </span>
              {attachment.importStatus === "skipped_too_large" ||
              attachment.importStatus === "skipped_error" ? (
                <span
                  className="flex-none text-[10px] font-semibold text-[#a65349]"
                  title="Microsoft's file could not be imported"
                >
                  Not imported
                </span>
              ) : (
                <button
                  className="grid size-6 flex-none place-items-center rounded-sm text-[#2564cf] hover:bg-[#e5efff] dark:text-[#69a7ff]"
                  onClick={() => {
                    void handleDownload(attachment);
                  }}
                  aria-label={`Download ${attachment.fileName}`}
                >
                  <Download className="size-3.5" aria-hidden="true" />
                </button>
              )}
              {canWrite && !offline && (
                <button
                  className="grid size-6 flex-none place-items-center rounded-sm text-[#a65349] hover:bg-[#f6e9e7]"
                  onClick={() => setDeletingId(attachment.id)}
                  aria-label={`Delete ${attachment.fileName}`}
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </button>
              )}
              {deletingId === attachment.id && (
                <span className="flex flex-none items-center gap-1">
                  <button
                    className="rounded-sm bg-[#a65349] px-1.5 py-0.5 text-[10px] font-semibold text-white"
                    onClick={() => {
                      void handleDelete(attachment);
                    }}
                  >
                    Delete
                  </button>
                  <button
                    className="rounded-sm border border-[#d2d0ce] px-1.5 py-0.5 text-[10px]"
                    onClick={() => setDeletingId(null)}
                  >
                    Cancel
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
