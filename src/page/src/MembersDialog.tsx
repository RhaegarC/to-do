import { Loader2, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import type { ApiList } from "./api/lists";
import { ApiError } from "./api/lists";
import {
  fetchMembers,
  leaveList,
  removeMember,
  transferOwnership,
  type ListMember,
} from "./api/members";
import {
  createInvite,
  fetchListInvites,
  inviteUrl,
  resendInvite,
  revokeInvite,
  type ApiInvite,
} from "./api/invites";
import { useDialogFocus } from "./useDialogFocus";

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
  const dialogRef = useDialogFocus<HTMLDivElement>(onClose);
  const [pending, setPending] = useState<PendingMemberAction>(null);
  const [invites, setInvites] = useState<ApiInvite[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [inviteNotice, setInviteNotice] = useState<string | null>(null);
  const [sendingInvite, setSendingInvite] = useState(false);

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

  useEffect(() => {
    if (list.role !== "owner") {
      setInvites([]);
      return;
    }

    let active = true;

    fetchListInvites(token, list.id)
      .then((next) => {
        if (active) {
          setInvites(next);
        }
      })
      .catch(() => {
        // Invitations remain unavailable without breaking member management.
      });

    return () => {
      active = false;
    };
  }, [list.id, list.role, token]);

  async function refreshInvites() {
    try {
      setInvites(await fetchListInvites(token, list.id));
    } catch {
      // The visible error already covers the failed action.
    }
  }

  async function submitInvite(event: FormEvent) {
    event.preventDefault();
    const email = inviteEmail.trim();

    if (!email || !isOwner) {
      return;
    }

    setSendingInvite(true);
    setError(null);
    setInviteNotice(null);

    try {
      const created = await createInvite(token, list.id, email);
      setInviteEmail("");
      setInviteLink(inviteUrl(created.invitePath));
      setInviteNotice(
        created.emailSent
          ? "Invitation sent."
          : "Email delivery is unavailable. Share this link directly.",
      );
      await refreshInvites();
    } catch (inviteError) {
      setError(errorMessage(inviteError));
    } finally {
      setSendingInvite(false);
    }
  }

  async function copyInviteLink(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      setInviteNotice("Invite link copied.");
    } catch {
      setInviteNotice("Copy the link manually.");
    }
  }

  async function handleRevoke(inviteId: string) {
    setBusy(true);
    setError(null);
    try {
      await revokeInvite(token, list.id, inviteId);
      setInvites((current) =>
        current.map((invite) =>
          invite.id === inviteId
            ? { ...invite, status: "revoked", revokedAt: new Date().toISOString() }
            : invite,
        ),
      );
    } catch (revokeError) {
      setError(errorMessage(revokeError));
    } finally {
      setBusy(false);
    }
  }

  async function handleResend(inviteId: string) {
    setBusy(true);
    setError(null);
    try {
      const created = await resendInvite(token, list.id, inviteId);
      setInviteLink(inviteUrl(created.invitePath));
      setInviteNotice(
        created.emailSent
          ? "Invitation resent."
          : "Email delivery is unavailable. Share this link directly.",
      );
      await refreshInvites();
    } catch (resendError) {
      setError(errorMessage(resendError));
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
        ref={dialogRef}
        tabIndex={-1}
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
              {isOwner ? "You own this list" : "Shared list member"}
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

          {isOwner && (
            <form
              className="mb-4 rounded-sm border border-[#e1dfdd] p-3 dark:border-[#3b3a39]"
              onSubmit={submitInvite}
            >
              <h3 className="text-xs font-semibold">Invite by email</h3>
              <p className="mt-0.5 text-[10px] text-[#797775] dark:text-[#c8c6c4]">
                Every member can edit all items in this list.
              </p>
              <div className="mt-2 flex gap-2">
                <input
                  className="h-9 min-w-0 flex-1 rounded-sm border border-[#d2d0ce] bg-transparent px-2.5 text-sm dark:border-[#484644]"
                  type="email"
                  value={inviteEmail}
                  onChange={(event) => setInviteEmail(event.target.value)}
                  placeholder="name@example.com"
                  aria-label="Invite email"
                  disabled={sendingInvite}
                  required
                />
                <button
                  className="min-h-9 flex-none rounded-sm bg-[#2564cf] px-3 text-xs font-semibold text-white disabled:opacity-60"
                  type="submit"
                  disabled={sendingInvite}
                >
                  {sendingInvite ? "Sending…" : "Send invite"}
                </button>
              </div>

              {inviteNotice && (
                <p className="mt-2 text-[11px] text-[#6b5200] dark:text-[#f3d98b]">
                  {inviteNotice}
                </p>
              )}

              {inviteLink && (
                <div className="mt-2 flex gap-2">
                  <input
                    className="h-8 min-w-0 flex-1 rounded-sm border border-[#d2d0ce] bg-[#f7f7f7] px-2 text-[10px] dark:border-[#484644] dark:bg-[#1b1a19]"
                    value={inviteLink}
                    readOnly
                    aria-label="Invite link"
                  />
                  <button
                    className="min-h-8 flex-none rounded-sm border border-[#d2d0ce] px-2 text-[10px] font-semibold dark:border-[#484644]"
                    type="button"
                    onClick={() => {
                      void copyInviteLink(inviteLink);
                    }}
                  >
                    Copy
                  </button>
                </div>
              )}

              {invites.some((invite) => invite.status === "pending") && (
                <div className="mt-3 border-t border-[#e1dfdd] pt-2 dark:border-[#3b3a39]">
                  <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#999c96]">
                    Pending invitations
                  </p>
                  {invites
                    .filter((invite) => invite.status === "pending")
                    .map((invite) => (
                      <div
                        key={invite.id}
                        className="mt-1 flex items-center gap-2 text-[11px]"
                      >
                        <span className="min-w-0 flex-1 truncate">{invite.email}</span>
                        <button
                          className="text-[10px] font-semibold text-[#2564cf] dark:text-[#69a7ff]"
                          type="button"
                          onClick={() => {
                            void handleResend(invite.id);
                          }}
                          disabled={busy}
                        >
                          Resend
                        </button>
                        <button
                          className="text-[10px] font-semibold text-[#a65349]"
                          type="button"
                          onClick={() => {
                            void handleRevoke(invite.id);
                          }}
                          disabled={busy}
                        >
                          Revoke
                        </button>
                      </div>
                    ))}
                </div>
              )}
            </form>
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

                    <span className="rounded bg-[#e4e8e3] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[#6e7c72] dark:bg-[#3b3a39] dark:text-[#d2d0ce]">
                      {member.role === "owner" ? "Owner" : "Member"}
                    </span>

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
              Only the owner can remove members or transfer ownership.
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
