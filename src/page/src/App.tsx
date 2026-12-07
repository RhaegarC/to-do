import type { AccountInfo } from "@azure/msal-browser";
import { useEffect, useState, type ReactNode } from "react";
import {
  adminConsentUrl,
  apiBaseUrl,
  getApiToken,
  initializeAuth,
  isAuthConfigured,
  signIn,
  signOut,
} from "./auth/msal";

type MeResponse = {
  user: {
    id: string;
    email: string | null;
    displayName: string;
  };
  settings: {
    timeZone: string;
    theme: string;
    firstDayOfWeek: number;
    defaultListId: string | null;
  };
  pendingInviteCount: number;
};

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f3f2f1] px-6 text-[#323130]">
      <section className="w-full max-w-md rounded-sm bg-white p-8 shadow-sm">{children}</section>
    </main>
  );
}

function formatAuthError(error: unknown, fallback: string): string {
  if (error && typeof error === "object") {
    const candidate = error as {
      errorCode?: string;
      subError?: string;
      message?: string;
    };
    const code = candidate.errorCode ?? candidate.subError;
    const detail = candidate.message?.trim();

    if (code && detail) {
      return `${fallback} (${code}: ${detail})`;
    }

    if (code) {
      return `${fallback} (${code})`;
    }

    if (detail) {
      return `${fallback} (${detail})`;
    }
  }

  return fallback;
}

export default function App() {
  const [account, setAccount] = useState<AccountInfo | null>(null);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    initializeAuth()
      .then((nextAccount) => {
        if (active) {
          setAccount(nextAccount);
          setLoading(false);
        }
      })
      .catch((authError) => {
        if (import.meta.env.DEV) {
          console.error("Microsoft sign-in failed", authError);
        }

        if (active) {
          setError(
            formatAuthError(authError, "Sign-in could not be completed. Please try again."),
          );
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!account || !apiBaseUrl) {
      return;
    }

    let active = true;

    setLoading(true);
    getApiToken(account)
      .then(async (token) => {
        const response = await fetch(`${apiBaseUrl}/api/v1/me`, {
          headers: { Authorization: `Bearer ${token}` },
        });

        if (!response.ok) {
          throw new Error("me_failed");
        }

        const body = (await response.json()) as MeResponse;

        if (active) {
          setMe(body);
          setError(null);
        }
      })
      .catch(() => {
        if (active) {
          setError("We could not load your account.");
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
  }, [account]);

  const consent =
    account?.tenantId && error ? adminConsentUrl(account.tenantId) : null;

  async function handleSignOut() {
    if (account) {
      await signOut(account);
    }

    setAccount(null);
    setMe(null);
  }

  return (
    <Shell>
      <p className="text-xs font-semibold uppercase tracking-[0.09em] text-[#797775]">Taskline</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">ToDo</h1>

      {!isAuthConfigured ? (
        <p className="mt-4 text-sm text-[#797775]">
          Microsoft sign-in is not configured for this environment.
        </p>
      ) : loading && !account ? (
        <p className="mt-4 text-sm text-[#797775]">Checking your Microsoft account…</p>
      ) : !account ? (
        <>
          <p className="mt-4 text-sm text-[#797775]">
            Sign in with your Microsoft account to continue.
          </p>
          <button
            className="mt-6 min-h-11 w-full rounded-sm bg-[#2564cf] px-4 text-sm font-semibold text-white hover:bg-[#1d4f9f] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2564cf]"
            onClick={() => {
              signIn().catch((authError) => {
                if (import.meta.env.DEV) {
                  console.error("Microsoft sign-in failed to start", authError);
                }

                setError(
                  formatAuthError(authError, "Microsoft sign-in could not be started."),
                );
              });
            }}
          >
            Continue with Microsoft
          </button>
          {error && <p className="mt-4 text-sm text-[#a65349]">{error}</p>}
        </>
      ) : (
        <>
          <p className="mt-4 text-sm text-[#797775]">
            Signed in as{" "}
            <strong className="font-semibold text-[#323130]">
              {me?.user.displayName ?? account.name ?? "your Microsoft account"}
            </strong>
            {me?.user.email ? ` (${me.user.email})` : ""}.
          </p>

          {loading ? (
            <p className="mt-4 text-sm text-[#797775]">Loading your account…</p>
          ) : error ? (
            <p className="mt-4 text-sm text-[#a65349]">{error}</p>
          ) : (
            <p className="mt-4 text-sm text-[#797775]">
              Your lists arrive in the next sprint. Your timezone is set to{" "}
              <strong className="font-semibold text-[#323130]">
                {me?.settings.timeZone ?? "UTC"}
              </strong>
              .
            </p>
          )}

          {consent && (
            <p className="mt-4 text-sm text-[#797775]">
              Your organization may need to approve ToDo first.{" "}
              <a className="font-semibold text-[#2564cf] underline" href={consent}>
                Request admin approval
              </a>
              .
            </p>
          )}

          <button
            className="mt-6 min-h-11 w-full rounded-sm border border-[#d2d0ce] px-4 text-sm font-semibold text-[#323130] hover:bg-[#f3f2f1] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2564cf]"
            onClick={() => {
              handleSignOut().catch(() => setError("Sign-out could not be completed."));
            }}
          >
            Sign out
          </button>
        </>
      )}
    </Shell>
  );
}
