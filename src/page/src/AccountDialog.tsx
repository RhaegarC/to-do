import type { AccountInfo } from "@azure/msal-browser";
import {
  AlertTriangle,
  ArrowRightLeft,
  Loader2,
  ShieldAlert,
  Trash2,
  UserX,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { deleteAccount, fetchDeletionPreflight, type DeletionPreflight } from "./api/account";
import { ApiError } from "./api/client";
import { deleteList } from "./api/lists";
import { transferOwnership } from "./api/members";
import { reauthenticate } from "./auth/msal";

type AccountDialogProps = {
  account: AccountInfo;
  token: string;
  onClose: () => void;
  onDeleted: () => void;
  onChanged: () => void;
};

function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : "The account action could not be completed.";
}

export default function AccountDialog({
  account,
  token,
  onClose,
  onDeleted,
  onChanged,
}: AccountDialogProps) {
  const [preflight, setPreflight] = useState<DeletionPreflight | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [targets, setTargets] = useState<Record<string, string>>({});
  const [deleteListId, setDeleteListId] = useState<string | null>(null);

  async function refresh() {
    const next = await fetchDeletionPreflight(token);
    setPreflight(next);
    setTargets((current) => {
      const updated = { ...current };

      for (const list of next.ownedSharedLists) {
        if (!updated[list.id]) {
          updated[list.id] = list.members.find((member) => member.role !== "owner")?.userId ?? "";
        }
      }

      return updated;
    });
    onChanged();
  }

  useEffect(() => {
    let active = true;

    refresh()
      .catch((loadError) => {
        if (active) {
          setError(errorMessage(loadError));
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
  }, [token]);

  async function transfer(listId: string) {
    const target = targets[listId];

    if (!target) {
      return;
    }

    setBusy(true);
    setError(null);

    try {
      await transferOwnership(token, listId, target);
      await refresh();
    } catch (transferError) {
      setError(errorMessage(transferError));
    } finally {
      setBusy(false);
    }
  }

  async function removeSharedList(listId: string) {
    setBusy(true);
    setError(null);

    try {
      await deleteList(token, listId);
      setDeleteListId(null);
      await refresh();
    } catch (deleteError) {
      setError(errorMessage(deleteError));
    } finally {
      setBusy(false);
    }
  }

  async function confirmDeletion() {
    if (!preflight || preflight.blocked || confirmation !== "DELETE") {
      return;
    }

    setBusy(true);
    setError(null);

    try {
      const freshToken = await reauthenticate(account);
      await deleteAccount(freshToken);
      onDeleted();
    } catch (deleteError) {
      setError(errorMessage(deleteError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1b1f1b]/40 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-title"
    >
      <div className="max-h-[90dvh] w-full max-w-[640px] overflow-y-auto rounded-sm border border-[#e1dfdd] bg-white p-6 shadow-2xl dark:border-[#3b3a39] dark:bg-[#252423]">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#797775] dark:text-[#a19f9d]">
              Account
            </p>
            <h2 id="account-title" className="mt-1 text-2xl font-semibold tracking-tight">
              {account.name ?? account.username}
            </h2>
            <p className="mt-1 text-sm text-[#797775] dark:text-[#a19f9d]">
              {account.username}
            </p>
          </div>
          <button
            className="grid size-9 place-items-center rounded-sm text-[#605e5c] hover:bg-[#f3f2f1] dark:text-[#c8c6c4] dark:hover:bg-[#323130]"
            onClick={onClose}
            aria-label="Close account"
          >
            <X className="size-[18px]" aria-hidden="true" />
          </button>
        </div>

        {loading && (
          <p className="mt-6 flex items-center gap-2 text-sm text-[#797775] dark:text-[#c8c6c4]">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            Checking your account…
          </p>
        )}

        {!loading && preflight?.blocked && (
          <div className="mt-6">
            <p className="flex items-start gap-2 rounded-sm border border-[#e8b4ae] bg-[#fdf3f2] p-3 text-sm text-[#a65349] dark:border-[#6b302b] dark:bg-[#3a211f] dark:text-[#f3b1a9]">
              <ShieldAlert className="mt-0.5 size-4 flex-none" aria-hidden="true" />
              You own shared lists. Transfer each one to another member or delete it before deleting
              your account.
            </p>

            <div className="mt-4 space-y-3">
              {preflight.ownedSharedLists.map((list) => (
                <div
                  key={list.id}
                  className="rounded-sm border border-[#e1dfdd] p-3 dark:border-[#3b3a39]"
                >
                  <p className="text-sm font-semibold">{list.name}</p>
                  <p className="mt-1 text-[11px] text-[#797775] dark:text-[#a19f9d]">
                    {list.members.length} members
                  </p>

                  {list.members.some((member) => member.role !== "owner") ? (
                    <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                      <select
                        className="min-h-9 min-w-0 flex-1 rounded-sm border border-[#d2d0ce] bg-white px-2 text-xs dark:border-[#484644] dark:bg-[#323130]"
                        value={targets[list.id] ?? ""}
                        onChange={(event) => {
                          setTargets((current) => ({
                            ...current,
                            [list.id]: event.target.value,
                          }));
                        }}
                        aria-label={`New owner for ${list.name}`}
                      >
                        {list.members
                          .filter((member) => member.role !== "owner")
                          .map((member) => (
                            <option key={member.userId} value={member.userId}>
                              {member.displayName}
                            </option>
                          ))}
                      </select>
                      <button
                        className="flex min-h-9 items-center justify-center gap-1.5 rounded-sm bg-[#2564cf] px-3 text-xs font-semibold text-white hover:bg-[#1d4f9f] disabled:opacity-60"
                        onClick={() => {
                          void transfer(list.id);
                        }}
                        disabled={busy || !targets[list.id]}
                      >
                        <ArrowRightLeft className="size-3.5" aria-hidden="true" />
                        Transfer
                      </button>
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-[#797775] dark:text-[#a19f9d]">
                      Add a member in the Members dialog before transferring.
                    </p>
                  )}

                  {deleteListId === list.id ? (
                    <div className="mt-2 flex items-center gap-2">
                      <span className="text-xs text-[#a65349]">Delete this list permanently?</span>
                      <button
                        className="rounded-sm bg-[#a65349] px-2 py-1 text-[10px] font-semibold text-white"
                        onClick={() => {
                          void removeSharedList(list.id);
                        }}
                        disabled={busy}
                      >
                        Delete
                      </button>
                      <button
                        className="rounded-sm border border-[#d2d0ce] px-2 py-1 text-[10px] dark:border-[#484644]"
                        onClick={() => setDeleteListId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      className="mt-2 flex items-center gap-1 text-[11px] font-semibold text-[#a65349]"
                      onClick={() => setDeleteListId(list.id)}
                    >
                      <Trash2 className="size-3" aria-hidden="true" />
                      Delete list instead
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {!loading && preflight && !preflight.blocked && (
          <div className="mt-6">
            <div className="flex items-start gap-2 rounded-sm border border-[#e8b4ae] bg-[#fdf3f2] p-3 text-sm leading-relaxed text-[#a65349] dark:border-[#6b302b] dark:bg-[#3a211f] dark:text-[#f3b1a9]">
              <UserX className="mt-0.5 size-4 flex-none" aria-hidden="true" />
              <span>
                Deleting your account removes your personal lists, settings, memberships, My Day,
                import history, and personal attachments. Content you created in someone else&apos;s
                shared list stays and is attributed to <strong>Deleted user</strong>.
              </span>
            </div>

            <p className="mt-3 flex items-start gap-2 text-[13px] leading-relaxed text-[#797775] dark:text-[#a19f9d]">
              <AlertTriangle className="mt-0.5 size-4 flex-none" aria-hidden="true" />
              {preflight.disclosure}
            </p>

            <label className="mt-4 block text-xs font-semibold">
              Type DELETE to confirm
              <input
                className="mt-1 h-10 w-full rounded-sm border border-[#d2d0ce] bg-white px-3 text-sm font-normal dark:border-[#484644] dark:bg-[#323130]"
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                autoComplete="off"
              />
            </label>

            <button
              className="mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-sm bg-[#a65349] px-4 text-sm font-semibold text-white hover:bg-[#8d443c] disabled:cursor-not-allowed disabled:opacity-50"
              onClick={() => {
                void confirmDeletion();
              }}
              disabled={busy || confirmation !== "DELETE"}
            >
              {busy ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <UserX className="size-4" aria-hidden="true" />
              )}
              Re-authenticate and delete account
            </button>
          </div>
        )}

        {error && <p className="mt-4 text-sm text-[#a65349]">{error}</p>}
      </div>
    </div>
  );
}
