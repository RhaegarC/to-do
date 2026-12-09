import type { AccountInfo } from "@azure/msal-browser";
import { Check, Loader2, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { ApiError } from "./api/client";
import { acceptInvite, previewInvite, type InvitePreview } from "./api/invites";
import { getApiToken, isAuthConfigured, signIn, signOut } from "./auth/msal";

type InvitePageProps = {
  token: string;
  account: AccountInfo | null;
};

function saveInviteToken(token: string) {
  sessionStorage.setItem("todo-invite-token", token);
}

function clearInviteToken() {
  sessionStorage.removeItem("todo-invite-token");
}

function formatExpiry(value: string): string {
  return new Date(value).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export default function InvitePage({ token, account }: InvitePageProps) {
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [accepting, setAccepting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mismatchEmail, setMismatchEmail] = useState<string | null>(null);
  const [joinedList, setJoinedList] = useState<{ id: string; name: string } | null>(null);

  useEffect(() => {
    let active = true;

    previewInvite(token)
      .then((result) => {
        if (active) {
          setPreview(result);
        }
      })
      .catch(() => {
        if (active) {
          setError("We could not load this invitation.");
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

  function goToApp() {
    clearInviteToken();
    window.location.assign("/");
  }

  function startSignIn() {
    saveInviteToken(token);
    signIn().catch(() => {
      setError("Microsoft sign-in could not be started.");
    });
  }

  async function joinList() {
    if (!account) {
      startSignIn();
      return;
    }

    setAccepting(true);
    setError(null);
    setMismatchEmail(null);

    try {
      const accessToken = await getApiToken(account);
      const result = await acceptInvite(accessToken, token);
      setJoinedList(result.list);
      clearInviteToken();
    } catch (joinError) {
      if (joinError instanceof ApiError && joinError.code === "conflict") {
        const details = joinError.details as { email?: string } | null;
        setMismatchEmail(details?.email ?? "another Microsoft account");
        setError("This invitation belongs to a different email address.");
      } else if (joinError instanceof ApiError && joinError.status === 404) {
        setError("This invitation is no longer available.");
      } else {
        setError("We could not join this list. Please try again.");
      }
    } finally {
      setAccepting(false);
    }
  }

  async function switchAccount() {
    saveInviteToken(token);

    if (account) {
      await signOut(account);
    } else {
      startSignIn();
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#f3f2f1] px-6 text-[#323130] dark:bg-[#1b1a19] dark:text-[#f3f2f1]">
      <section className="w-full max-w-md rounded-sm bg-white p-8 shadow-sm dark:bg-[#292929]">
        <p className="text-xs font-semibold uppercase tracking-[0.09em] text-[#797775] dark:text-[#c8c6c4]">
          ToDo
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">Shared list invitation</h1>

        {loading ? (
          <p className="mt-6 flex items-center gap-2 text-sm text-[#797775] dark:text-[#c8c6c4]">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            Loading invitation…
          </p>
        ) : joinedList ? (
          <>
            <p className="mt-4 flex items-center gap-2 text-sm text-[#107c10]">
              <Check className="size-4" aria-hidden="true" />
              You joined “{joinedList.name}”.
            </p>
            <p className="mt-2 text-sm text-[#797775] dark:text-[#c8c6c4]">
              Everyone in this shared list can edit its items.
            </p>
            <button
              className="mt-6 min-h-11 w-full rounded-sm bg-[#2564cf] px-4 text-sm font-semibold text-white hover:bg-[#1d4f9f]"
              onClick={goToApp}
            >
              Open ToDo
            </button>
          </>
        ) : preview?.status === "pending" ? (
          <>
            {error && (
              <div className="mt-4 rounded-sm bg-[#f6e9e7] px-3 py-2 text-sm text-[#a65349] dark:bg-[#3a2623]">
                {error}
              </div>
            )}

            <div className="mt-5 rounded-sm border border-[#e1dfdd] p-4 dark:border-[#3b3a39]">
              <div className="flex items-start gap-3">
                <span className="grid size-10 flex-none place-items-center rounded-full bg-[#e5efff] text-[#2564cf] dark:bg-[#263b5e] dark:text-[#69a7ff]">
                  <Users className="size-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold">{preview.listName}</h2>
                  <p className="mt-1 text-sm text-[#797775] dark:text-[#c8c6c4]">
                    {preview.inviterName} invited you to collaborate.
                  </p>
                  <p className="mt-2 text-xs text-[#797775] dark:text-[#a19f9d]">
                    Expires {formatExpiry(preview.expiresAt)}. As a member, you can edit all items
                    in this list.
                  </p>
                </div>
              </div>
            </div>

            {mismatchEmail && (
              <div className="mt-4 rounded-sm bg-[#fff4d6] px-3 py-2 text-xs text-[#6b5200] dark:bg-[#3a321c] dark:text-[#f3d98b]">
                This invitation is for {mismatchEmail}. Switch to that Microsoft account to join.
              </div>
            )}

            {!isAuthConfigured ? (
              <p className="mt-5 text-sm text-[#797775] dark:text-[#c8c6c4]">
                Microsoft sign-in is not configured for this environment.
              </p>
            ) : account ? (
              <div className="mt-5 space-y-2">
                <button
                  className="min-h-11 w-full rounded-sm bg-[#2564cf] px-4 text-sm font-semibold text-white hover:bg-[#1d4f9f] disabled:opacity-60"
                  onClick={() => {
                    void joinList();
                  }}
                  disabled={accepting}
                >
                  {accepting ? "Joining…" : "Join list"}
                </button>
                <button
                  className="min-h-10 w-full rounded-sm border border-[#d2d0ce] px-4 text-xs font-semibold hover:bg-[#f3f2f1] dark:border-[#484644] dark:hover:bg-[#323130]"
                  onClick={() => {
                    void switchAccount();
                  }}
                  disabled={accepting}
                >
                  Use a different account
                </button>
              </div>
            ) : (
              <button
                className="mt-5 min-h-11 w-full rounded-sm bg-[#2564cf] px-4 text-sm font-semibold text-white hover:bg-[#1d4f9f]"
                onClick={startSignIn}
              >
                Sign in to join
              </button>
            )}

            <button
              className="mt-3 min-h-9 w-full text-xs font-semibold text-[#797775] hover:text-[#2564cf] dark:text-[#c8c6c4]"
              onClick={goToApp}
            >
              Back to ToDo
            </button>
          </>
        ) : (
          <>
            <p className="mt-4 text-sm text-[#797775] dark:text-[#c8c6c4]">
              This invitation is unavailable, expired, or already used.
            </p>
            {error && <p className="mt-2 text-sm text-[#a65349]">{error}</p>}
            <button
              className="mt-6 min-h-11 w-full rounded-sm border border-[#d2d0ce] px-4 text-sm font-semibold hover:bg-[#f3f2f1] dark:border-[#484644] dark:hover:bg-[#323130]"
              onClick={goToApp}
            >
              Back to ToDo
            </button>
          </>
        )}
      </section>
    </main>
  );
}
