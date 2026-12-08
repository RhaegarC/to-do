import { Loader2, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { ApiList } from "./api/lists";
import { ApiError } from "./api/lists";
import {
  changeMemberRole,
  fetchMembers,
  leaveList,
  removeMember,
  transferOwnership,
  type ListMember,
} from "./api/members";

type MembersDialogProps = {
  list: ApiList;
  token: string;
  currentUserId: string;
  onClose: () => void;
  onRefreshLists: () => Promise<void>;
  onLeft: () => void;
};

type PendingMemberAction =
  | { kind: "remove"; member: ListMember }
  | { kind: "transfer"; member: ListMember }
  | { kind: "leave" }
  | null;

function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : "The request could not be completed.";
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);

  return parts.length
    ? parts
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() ?? "")
        .join("")
    : "U";
}

export default function MembersDialog({
  list,
  token,
  currentUserId,
  onClose,
  onRefreshLists,
  onLeft,
}: MembersDialogProps) {
  const [members, setMembers] = useState<ListMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingMemberAction>(null);

  useEffect(() => {
    let active = true;

    fetchMembers(token, list.id)
      .then((next) => {
        if (active) {
          setMembers(next);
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
  }, [list.id, token]);

  const currentRole =
    members.find((member) => member.userId === currentUserId)?.role ?? list.role;
  const isOwner = currentRole === "owner";

  async function updateRole(member: ListMember, role: "editor" | "viewer") {
    setBusy(true);
    setError(null);
    try {
      const updated = await changeMemberRole(token, list.id, member.userId, role);
      setMembers((current) =>
        current.map((entry) => (entry.userId === updated.userId ? updated : entry)),
      );
    } catch (changeError) {
      setError(errorMessage(changeError));
    } finally {
      setBusy(false);
    }
  }

  async function confirmPending() {
    if (!pending) {
      return;
    }

    setBusy(true);
    setError(null);

    try {
      if (pending.kind === "remove") {
        await removeMember(token, list.id, pending.member.userId);
        setMembers((current) =>
          current.filter((member) => member.userId !== pending.member.userId),
        );
      } else if (pending.kind === "transfer") {
        const next = await transferOwnership(token, list.id, pending.member.userId);
        setMembers(next);
        await onRefreshLists();
      } else {
        await leaveList(token, list.id);
        onLeft();
        return;
      }

      setPending(null);
    } catch (actionError) {
      setError(errorMessage(actionError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/35 p-4">
      <div
        className="flex max-h-[85dvh] w-full max-w-lg flex-col rounded-sm bg-white text-[#323130] shadow-xl dark:bg-[#292929] dark:text-[#f3f2f1]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="members-dialog-title"
      >
        <header className="flex items-center justify-between border-b border-[#e1dfdd] px-5 py-4 dark:border-[#3b3a39]">
          <div>
            <h2 id="members-dialog-title" className="text-lg font-semibold">
              Share “{list.name}”
            </h2>
            <p className="mt-0.5 text-xs text-[#797775] dark:text-[#c8c6c4]">
              {isOwner ? "You own this list" : `${currentRole} access`}
            </p>
          </div>
          <button
            className="grid size-8 place-items-center rounded-sm hover:bg-[#f3f2f1] dark:hover:bg-[#323130]"
            onClick={onClose}
            aria-label="Close members"
            disabled={busy}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {error && (
            <div className="mb-3 rounded-sm bg-[#f6e9e7] px-3 py-2 text-xs text-[#a65349] dark:bg-[#3a2623]">
              {error}
            </div>
          )}

          {pending && (
            <div className="mb-3 rounded-sm border border-[#e7c46a]/60 bg-[#fff4d6] p-3 text-xs text-[#6b5200] dark:border-[#6b5a2a] dark:bg-[#3a321c] dark:text-[#f3d98b]">
              <p>
                {pending.kind === "remove"
                  ? `Remove ${pending.member.displayName}? They lose access immediately.`
                  : pending.kind === "transfer"
                    ? `Transfer ownership to ${pending.member.displayName}? You will become an editor.`
                    : "Leave this list? You will lose access to it."}
              </p>
              <div className="mt-2 flex justify-end gap-2">
                <button
                  className="min-h-8 rounded-sm border border-current/30 px-3 text-[11px] font-semibold"
                  onClick={() => setPending(null)}
                  disabled={busy}
                >
                  Cancel
                </button>
                <button
                  className="min-h-8 rounded-sm bg-[#a65349] px-3 text-[11px] font-semibold text-white disabled:opacity-60"
                  onClick={() => {
                    void confirmPending();
                  }}
                  disabled={busy}
                >
                  {pending.kind === "transfer"
                    ? "Transfer"
                    : pending.kind === "remove"
                      ? "Remove"
                      : "Leave"}
                </button>
              </div>
            </div>
          )}

          {loading ? (
            <p className="flex items-center justify-center gap-2 py-8 text-xs text-[#797775] dark:text-[#c8c6c4]">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Loading members…
            </p>
          ) : (
            <div className="space-y-1">
              {members.map((member) => {
                const isSelf = member.userId === currentUserId;

                return (
                  <div
                    key={member.userId}
                    className="flex items-center gap-3 rounded-sm px-2 py-2 hover:bg-[#f7f7f7] dark:hover:bg-[#323130]"
                  >
                    <span className="grid size-8 flex-none place-items-center rounded-full bg-[#7671a7] text-[10px] font-bold text-white">
                      {initials(member.displayName)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <strong className="block truncate text-sm font-semibold">
                        {member.displayName}
                        {isSelf ? " (you)" : ""}
                      </strong>
                      {member.email && (
                        <small className="block truncate text-[10px] text-[#797775] dark:text-[#a19f9d]">
                          {member.email}
                        </small>
                      )}
                    </span>

                    {isOwner && member.role !== "owner" ? (
                      <select
                        className="h-8 rounded-sm border border-[#d2d0ce] bg-transparent px-1.5 text-[11px] dark:border-[#484644] dark:bg-[#292929]"
                        value={member.role}
                        onChange={(event) => {
                          void updateRole(
                            member,
                            event.target.value as "editor" | "viewer",
                          );
                        }}
                        disabled={busy}
                        aria-label={`Role for ${member.displayName}`}
                      >
                        <option value="editor">Editor</option>
                        <option value="viewer">Viewer</option>
                      </select>
                    ) : (
                      <span className="rounded bg-[#e4e8e3] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[#6e7c72] dark:bg-[#3b3a39] dark:text-[#d2d0ce]">
                        {member.role}
                      </span>
                    )}

                    {isOwner && member.role !== "owner" && (
                      <div className="flex flex-none gap-1">
                        <button
                          className="min-h-7 rounded-sm px-2 text-[10px] font-semibold text-[#2564cf] hover:bg-[#e5efff] dark:text-[#69a7ff] dark:hover:bg-[#263b5e]"
                          onClick={() => setPending({ kind: "transfer", member })}
                          disabled={busy}
                        >
                          Transfer
                        </button>
                        <button
                          className="min-h-7 rounded-sm px-2 text-[10px] font-semibold text-[#a65349] hover:bg-[#f6e9e7]"
                          onClick={() => setPending({ kind: "remove", member })}
                          disabled={busy}
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <footer className="border-t border-[#e1dfdd] px-5 py-3 dark:border-[#3b3a39]">
          {isOwner ? (
            <p className="text-[11px] text-[#797775] dark:text-[#c8c6c4]">
              Email invitations arrive in the next feature. This dialog manages existing members.
            </p>
          ) : (
            <button
              className="min-h-9 rounded-sm border border-[#d2d0ce] px-3 text-xs font-semibold text-[#a65349] hover:bg-[#f6e9e7] dark:border-[#484644]"
              onClick={() => setPending({ kind: "leave" })}
              disabled={busy}
            >
              Leave list
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
