import type { AccountInfo } from "@azure/msal-browser";
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  ListChecks,
  Loader2,
  LogOut,
  MoreHorizontal,
  Pencil,
  Plus,
  Star,
  Trash2,
  Users,
  X,
} from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type FormEvent,
  type ReactNode,
  type SetStateAction,
} from "react";
import {
  ApiError,
  createList,
  deleteList,
  fetchLists,
  updateList,
  type ApiList,
  type ListUpdate,
} from "./api/lists";
import {
  adminConsentUrl,
  apiBaseUrl,
  getApiToken,
  initializeAuth,
  isAuthConfigured,
  signIn,
  signOut,
} from "./auth/msal";
import { sortKeyBetween } from "../../shared/lists";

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

type DialogState = { kind: "rename"; list: ApiList } | null;

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#f3f2f1] px-6 text-[#323130] dark:bg-[#1b1a19] dark:text-[#f3f2f1]">
      <section className="w-full max-w-md rounded-sm bg-white p-8 shadow-sm dark:bg-[#292929]">
        {children}
      </section>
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

function formatApiError(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message;
  }

  return "The request could not be completed.";
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);

  if (!parts.length) {
    return "T";
  }

  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function sortLists(lists: ApiList[]): ApiList[] {
  return [...lists].sort((left, right) => {
    if (left.sortKey !== right.sortKey) {
      return left.sortKey < right.sortKey ? -1 : 1;
    }

    return left.createdAt.localeCompare(right.createdAt);
  });
}

export default function App() {
  const [account, setAccount] = useState<AccountInfo | null>(null);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [lists, setLists] = useState<ApiList[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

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
    setError(null);

    getApiToken(account)
      .then(async (accessToken) => {
        const meResponse = await fetch(`${apiBaseUrl}/api/v1/me`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });

        if (!meResponse.ok) {
          throw new Error("me_failed");
        }

        const meBody = (await meResponse.json()) as MeResponse;
        const nextLists = await fetchLists(accessToken);

        if (active) {
          setToken(accessToken);
          setMe(meBody);
          setLists(sortLists(nextLists));
        }
      })
      .catch(() => {
        if (active) {
          setError("We could not load your lists.");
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
  }, [account, reloadKey]);

  const consent = account?.tenantId && error ? adminConsentUrl(account.tenantId) : null;

  async function handleSignOut() {
    if (account) {
      await signOut(account);
    }

    setAccount(null);
    setMe(null);
    setToken(null);
    setLists([]);
  }

  if (!isAuthConfigured) {
    return (
      <Shell>
        <p className="text-xs font-semibold uppercase tracking-[0.09em] text-[#797775] dark:text-[#c8c6c4]">
          ToDo
        </p>
        <p className="mt-4 text-sm text-[#797775] dark:text-[#c8c6c4]">
          Microsoft sign-in is not configured for this environment.
        </p>
      </Shell>
    );
  }

  if (loading && !account) {
    return (
      <Shell>
        <p className="text-sm text-[#797775] dark:text-[#c8c6c4]">
          Checking your Microsoft account…
        </p>
      </Shell>
    );
  }

  if (!account) {
    return (
      <Shell>
        <p className="text-xs font-semibold uppercase tracking-[0.09em] text-[#797775] dark:text-[#c8c6c4]">
          ToDo
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">Welcome back</h1>
        <p className="mt-4 text-sm text-[#797775] dark:text-[#c8c6c4]">
          Sign in with your Microsoft account to keep your lists in one place.
        </p>
        <button
          className="mt-6 min-h-11 w-full rounded-sm bg-[#2564cf] px-4 text-sm font-semibold text-white hover:bg-[#1d4f9f] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2564cf]"
          onClick={() => {
            signIn().catch((authError) => {
              if (import.meta.env.DEV) {
                console.error("Microsoft sign-in failed to start", authError);
              }

              setError(formatAuthError(authError, "Microsoft sign-in could not be started."));
            });
          }}
        >
          Continue with Microsoft
        </button>
        {error && <p className="mt-4 text-sm text-[#a65349]">{error}</p>}
      </Shell>
    );
  }

  if (loading && !me) {
    return (
      <Shell>
        <p className="flex items-center gap-2 text-sm text-[#797775] dark:text-[#c8c6c4]">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          Loading your lists…
        </p>
      </Shell>
    );
  }

  if (!me || !token) {
    return (
      <Shell>
        <p className="text-sm text-[#a65349]">{error ?? "We could not load your account."}</p>
        {consent && (
          <p className="mt-4 text-sm text-[#797775] dark:text-[#c8c6c4]">
            Your organization may need to approve ToDo first.{" "}
            <a className="font-semibold text-[#2564cf] underline" href={consent}>
              Request admin approval
            </a>
            .
          </p>
        )}
        <div className="mt-6 flex gap-3">
          <button
            className="min-h-11 flex-1 rounded-sm bg-[#2564cf] px-3 text-sm font-semibold text-white hover:bg-[#1d4f9f]"
            onClick={() => setReloadKey((value) => value + 1)}
          >
            Try again
          </button>
          <button
            className="min-h-11 flex-1 rounded-sm border border-[#d2d0ce] px-3 text-sm font-semibold hover:bg-[#f3f2f1] dark:border-[#484644] dark:hover:bg-[#323130]"
            onClick={() => {
              handleSignOut().catch(() => setError("Sign-out could not be completed."));
            }}
          >
            Sign out
          </button>
        </div>
      </Shell>
    );
  }

  return (
    <Workspace
      account={account}
      me={me}
      token={token}
      lists={lists}
      setLists={setLists}
      onSignOut={() => {
        handleSignOut().catch(() => setError("Sign-out could not be completed."));
      }}
    />
  );
}

type WorkspaceProps = {
  account: AccountInfo;
  me: MeResponse;
  token: string;
  lists: ApiList[];
  setLists: Dispatch<SetStateAction<ApiList[]>>;
  onSignOut: () => void;
};

function Workspace({ account, me, token, lists, setLists, onSignOut }: WorkspaceProps) {
  const [selectedId, setSelectedId] = useState<string | null>(
    me.settings.defaultListId ?? lists[0]?.id ?? null,
  );
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [deleteTarget, setDeleteTarget] = useState<ApiList | null>(null);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [focusListNameId, setFocusListNameId] = useState<string | null>(null);

  const selected = lists.find((list) => list.id === selectedId) ?? null;
  const defaultList = lists.find((list) => list.isDefault) ?? null;

  useEffect(() => {
    if (selectedId && lists.some((list) => list.id === selectedId)) {
      return;
    }

    const fallback =
      lists.find((list) => list.id === me.settings.defaultListId) ?? lists[0] ?? null;
    setSelectedId(fallback?.id ?? null);
  }, [lists, me.settings.defaultListId, selectedId]);

  async function refreshAfterConflict() {
    try {
      setLists(sortLists(await fetchLists(token)));
    } catch {
      // The banner already tells the user the list changed.
    }
  }

  async function persistListUpdate(list: ApiList, update: ListUpdate) {
    const updated = await updateList(token, list.id, update);

    setLists((current) => {
      const next = current.map((item) => {
        if (item.id === updated.id) {
          return updated;
        }

        if (update.isDefault === true && item.isDefault) {
          return { ...item, isDefault: false };
        }

        return item;
      });

      return sortLists(next);
    });

    return updated;
  }

  async function createNewList() {
    if (creating) {
      return;
    }

    setCreating(true);
    setActionError(null);

    try {
      const created = await createList(token, "Untitled list");

      setLists((current) => sortLists([...current, created]));
      setSelectedId(created.id);
      setFocusListNameId(created.id);
      setSidebarOpen(false);
    } catch (error) {
      setActionError(formatApiError(error));
    } finally {
      setCreating(false);
    }
  }

  async function renameList(list: ApiList, name: string) {
    try {
      await persistListUpdate(list, { expectedVersion: list.version, name });
      setFocusListNameId(null);
    } catch (error) {
      setActionError(formatApiError(error));
      if (error instanceof ApiError && error.status === 409) {
        await refreshAfterConflict();
      }
      throw error;
    }
  }

  async function makeDefault(list: ApiList) {
    await persistListUpdate(list, { expectedVersion: list.version, isDefault: true });
  }

  async function removeList(list: ApiList) {
    setBusy(true);
    setActionError(null);

    try {
      await deleteList(token, list.id);
      setLists((current) => current.filter((item) => item.id !== list.id));
      setDeleteTarget(null);
      if (selectedId === list.id) {
        setSelectedId(null);
      }
    } catch (error) {
      setActionError(formatApiError(error));
      if (error instanceof ApiError && error.status === 409) {
        await refreshAfterConflict();
      }
    } finally {
      setBusy(false);
    }
  }

  async function moveList(list: ApiList, target: ApiList) {
    if (list.id === target.id) {
      return;
    }

    setActionError(null);

    const sourceIndex = lists.findIndex((item) => item.id === list.id);
    const targetIndex = lists.findIndex((item) => item.id === target.id);

    if (sourceIndex < 0 || targetIndex < 0) {
      return;
    }

    const remaining = lists.filter((item) => item.id !== list.id);
    const targetInRemaining = remaining.findIndex((item) => item.id === target.id);
    const insertionIndex =
      sourceIndex < targetIndex ? targetInRemaining + 1 : targetInRemaining;
    const reordered = [...remaining];
    reordered.splice(insertionIndex, 0, list);

    const updatedIndex = reordered.findIndex((item) => item.id === list.id);
    const before = reordered[updatedIndex - 1]?.sortKey ?? null;
    const after = reordered[updatedIndex + 1]?.sortKey ?? null;

    try {
      await persistListUpdate(list, {
        expectedVersion: list.version,
        sortKey: sortKeyBetween(before, after),
      });
    } catch (error) {
      setActionError(formatApiError(error));
      if (error instanceof ApiError && error.status === 409) {
        await refreshAfterConflict();
      }
    }
  }

  return (
    <main className="grid h-dvh grid-cols-[280px_minmax(420px,1fr)] overflow-hidden bg-[#f3f2f1] text-[#323130] max-[1100px]:grid-cols-[230px_minmax(400px,1fr)] max-md:block dark:bg-[#1b1a19] dark:text-[#f3f2f1]">
      {sidebarOpen && (
        <button
          className="fixed inset-0 z-30 bg-[#1b1f1b]/30 backdrop-blur-[2px] md:hidden"
          aria-label="Close navigation"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside
        className={`relative z-40 flex h-full min-h-0 flex-col border-r border-[#e1dfdd] bg-[#f7f7f7] px-3 pb-3 pt-[18px] max-md:fixed max-md:inset-0 max-md:w-full max-md:border-r-0 max-md:pt-12 max-md:transition-transform max-md:duration-200 ${
          sidebarOpen ? "max-md:translate-x-0" : "max-md:-translate-x-full"
        } dark:border-[#3b3a39] dark:bg-[#202020]`}
      >
        <div className="flex items-center gap-1">
          <button
            className="flex min-w-0 flex-1 items-center gap-2.5 rounded-sm p-2 text-left hover:bg-[#edebe9] dark:hover:bg-[#323130]"
            onClick={() => setSidebarOpen(false)}
            title={account.name ?? me.user.displayName}
          >
            <span className="grid size-[34px] flex-none place-items-center rounded-full bg-[#7671a7] text-[11px] font-bold text-white">
              {initials(me.user.displayName)}
            </span>
            <span className="min-w-0 flex-1">
              <strong className="block truncate text-[20px] font-semibold leading-tight">
                {me.user.displayName}
              </strong>
              {me.user.email && (
                <small className="block truncate text-[10px] text-[#797775] dark:text-[#a19f9d]">
                  {me.user.email}
                </small>
              )}
            </span>
          </button>
          <button
            className="grid size-9 place-items-center rounded-sm text-[#605e5c] hover:bg-[#e5efff] hover:text-[#2564cf] dark:text-[#c8c6c4] dark:hover:bg-[#263b5e]"
            onClick={onSignOut}
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut className="size-[18px]" aria-hidden="true" />
          </button>
          <button
            className="grid size-9 place-items-center rounded-sm text-[#605e5c] hover:bg-[#e5efff] hover:text-[#2564cf] md:hidden dark:text-[#c8c6c4]"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close lists"
          >
            <X className="size-[18px]" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 flex items-center justify-between px-2.5">
          <p className="text-[10px] font-bold uppercase tracking-[0.09em] text-[#999c96]">
            Lists
          </p>
          <span className="text-[10px] text-[#999c96]">{lists.length}</span>
        </div>

        <nav className="mt-1 min-h-0 flex-1 overflow-y-auto" aria-label="Lists">
          {lists.map((list, index) => (
            <ListNavItem
              key={list.id}
              list={list}
              active={selectedId === list.id}
              isDefault={list.isDefault}
              menuOpen={menuId === list.id}
              dragging={draggingId === list.id}
              dragOver={dragOverId === list.id}
              canMoveUp={index > 0}
              canMoveDown={index < lists.length - 1}
              openMenuUp={index >= lists.length - 3}
              onSelect={() => {
                setSelectedId(list.id);
                setMenuId(null);
                setSidebarOpen(false);
              }}
              onToggleMenu={() => setMenuId(menuId === list.id ? null : list.id)}
              onCloseMenu={() => setMenuId(null)}
              onRename={() => {
                setMenuId(null);
                setDialog({ kind: "rename", list });
              }}
              onSetDefault={() => {
                setMenuId(null);
                setActionError(null);
                makeDefault(list).catch(async (error) => {
                  setActionError(formatApiError(error));
                  if (error instanceof ApiError && error.status === 409) {
                    await refreshAfterConflict();
                  }
                });
              }}
              onMoveUp={() => {
                const target = lists[index - 1];
                setMenuId(null);
                if (target) {
                  void moveList(list, target);
                }
              }}
              onMoveDown={() => {
                const target = lists[index + 1];
                setMenuId(null);
                if (target) {
                  void moveList(list, target);
                }
              }}
              onDelete={() => {
                setMenuId(null);
                setDeleteTarget(list);
              }}
              onDragStart={() => setDraggingId(list.id)}
              onDragOver={() => setDragOverId(list.id)}
              onDrop={(sourceId) => {
                const source = lists.find((item) => item.id === sourceId);
                setDraggingId(null);
                setDragOverId(null);
                if (source) {
                  void moveList(source, list);
                }
              }}
              onDragEnd={() => {
                setDraggingId(null);
                setDragOverId(null);
              }}
            />
          ))}

          {!lists.length && (
            <div className="px-2.5 py-5 text-xs leading-relaxed text-[#797775] dark:text-[#a19f9d]">
              No lists yet. Create your first list to get started.
            </div>
          )}
        </nav>

        <button
          className="mt-3 flex w-full items-center gap-2.5 border-t border-[#e1dfdd] px-2.5 py-3 text-[13px] font-bold text-[#2564cf] hover:text-[#1d4f9f] disabled:cursor-wait disabled:opacity-60 dark:border-[#3b3a39] dark:text-[#69a7ff]"
          onClick={() => {
            void createNewList();
          }}
          disabled={creating}
        >
          {creating ? (
            <Loader2 className="size-[18px] animate-spin" aria-hidden="true" />
          ) : (
            <Plus className="size-[18px]" aria-hidden="true" />
          )}
          {creating ? "Creating…" : "New list"}
        </button>
      </aside>

      <section className="task-pane relative flex h-dvh min-w-0 flex-col overflow-hidden max-md:h-dvh">
        <header className="relative z-10 px-10 pb-5 pt-8 max-md:px-5 max-md:pt-3">
          <div className="mb-3 flex items-center justify-between md:hidden">
            <button
              className="flex items-center gap-1 text-[20px] font-medium text-white"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open lists"
            >
              <span className="text-[26px] font-light leading-none" aria-hidden="true">
                ‹
              </span>
              Lists
            </button>
            <span className="text-sm text-white/80">{lists.length}</span>
          </div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-white/70">
            Lists
          </p>
          {selected ? (
            <EditableListTitle
              key={selected.id}
              list={selected}
              shouldFocus={focusListNameId === selected.id}
              onFocusHandled={() => setFocusListNameId(null)}
              onSave={(name) => renameList(selected, name)}
            />
          ) : (
            <h1 className="mt-1 text-2xl font-semibold text-white drop-shadow-sm max-md:text-[34px]">
              Your lists
            </h1>
          )}
          <p className="mt-1 text-[13px] text-white/85">
            {selected
              ? selected.isDefault
                ? "Default list"
                : "Personal list"
              : lists.length
                ? "Choose a list to get started"
                : "Create a list to get started"}
          </p>
        </header>

        <div className="relative z-10 min-h-0 flex-1 overflow-y-auto px-10 pb-8 max-md:px-4">
          {actionError && (
            <div
              className="mb-4 flex items-start justify-between gap-3 rounded-sm bg-[#a65349]/95 px-3 py-2.5 text-sm text-white shadow-sm"
              role="alert"
            >
              <span>{actionError}</span>
              <button
                className="grid size-5 flex-none place-items-center rounded-sm hover:bg-white/15"
                onClick={() => setActionError(null)}
                aria-label="Dismiss error"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {selected ? (
            <div className="mx-auto mt-16 max-w-lg px-4 text-center text-white/90">
              <span className="mx-auto grid size-[60px] place-items-center rounded-[19px] bg-[#e5efff] text-[#2564cf] dark:bg-[#263b5e] dark:text-[#69a7ff]">
                <ListChecks className="size-7" aria-hidden="true" />
              </span>
              <h2 className="mt-4 text-[19px] font-semibold">No tasks yet</h2>
              <p className="mt-1 text-xs text-white/75">This list is ready for tasks.</p>
            </div>
          ) : (
            <div className="mx-auto mt-16 max-w-lg px-4 text-center text-white/90">
              <span className="mx-auto grid size-[60px] place-items-center rounded-[19px] bg-[#e5efff] text-[#2564cf] dark:bg-[#263b5e] dark:text-[#69a7ff]">
                <ListChecks className="size-7" aria-hidden="true" />
              </span>
              <h2 className="mt-4 text-[19px] font-semibold">
                {lists.length ? "Pick a list" : "Create your first list"}
              </h2>
              <p className="mt-1 text-xs text-white/75">
                {lists.length
                  ? "Choose a list from the sidebar."
                  : "Create your first list from the sidebar."}
              </p>
            </div>
          )}

          {defaultList && selected && defaultList.id !== selected.id && (
            <p className="mx-auto mt-4 max-w-lg text-center text-xs text-white/80">
              Your default list is “{defaultList.name}”.
            </p>
          )}
        </div>
      </section>

      {dialog?.kind === "rename" && (
        <ListNameDialog
          title="Rename list"
          submitLabel="Save"
          initialValue={dialog.list.name}
          onClose={() => setDialog(null)}
          onSubmit={async (name) => {
            await renameList(dialog.list, name);
            setDialog(null);
          }}
        />
      )}

      {deleteTarget && (
        <DeleteListDialog
          list={deleteTarget}
          busy={busy}
          onClose={() => setDeleteTarget(null)}
          onConfirm={() => removeList(deleteTarget)}
        />
      )}
    </main>
  );
}

function EditableListTitle({
  list,
  shouldFocus,
  onFocusHandled,
  onSave,
}: {
  list: ApiList;
  shouldFocus: boolean;
  onFocusHandled: () => void;
  onSave: (name: string) => Promise<void>;
}) {
  const [value, setValue] = useState(list.name);
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelRef = useRef(false);

  useEffect(() => {
    setValue(list.name);
  }, [list.id, list.name]);

  useEffect(() => {
    if (!shouldFocus) {
      return;
    }

    const input = inputRef.current;

    if (input) {
      input.focus();
      input.select();
    }

    onFocusHandled();
  }, [shouldFocus, onFocusHandled]);

  async function commit() {
    if (cancelRef.current) {
      cancelRef.current = false;
      setValue(list.name);
      return;
    }

    const name = value.trim();

    if (!name) {
      setValue(list.name);
      return;
    }

    if (name === list.name) {
      setValue(list.name);
      return;
    }

    try {
      await onSave(name);
    } catch {
      setValue(list.name);
    }
  }

  return (
    <input
      ref={inputRef}
      className="mt-1 w-full min-w-0 rounded-sm border-0 bg-transparent px-0 py-0 text-2xl font-semibold text-white drop-shadow-sm focus:bg-white/10 focus:px-1 focus:py-0.5 max-md:text-[34px]"
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => {
        void commit();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        } else if (event.key === "Escape") {
          event.preventDefault();
          cancelRef.current = true;
          event.currentTarget.blur();
        }
      }}
      maxLength={200}
      aria-label="List name"
      spellCheck={false}
    />
  );
}

type ListNavItemProps = {
  list: ApiList;
  active: boolean;
  isDefault: boolean;
  menuOpen: boolean;
  dragging: boolean;
  dragOver: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  openMenuUp: boolean;
  onSelect: () => void;
  onToggleMenu: () => void;
  onCloseMenu: () => void;
  onRename: () => void;
  onSetDefault: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDelete: () => void;
  onDragStart: () => void;
  onDragOver: () => void;
  onDrop: (sourceId: string) => void;
  onDragEnd: () => void;
};

function ListNavItem({
  list,
  active,
  isDefault,
  menuOpen,
  dragging,
  dragOver,
  canMoveUp,
  canMoveDown,
  openMenuUp,
  onSelect,
  onToggleMenu,
  onCloseMenu,
  onRename,
  onSetDefault,
  onMoveUp,
  onMoveDown,
  onDelete,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: ListNavItemProps) {
  return (
    <div
      className={`group relative flex items-center rounded-sm ${
        active
          ? "bg-[#e5efff] text-[#2564cf] dark:bg-[#263b5e] dark:text-[#69a7ff]"
          : "text-[#5d625c] hover:bg-[#edebe9] hover:text-[#323130] dark:text-[#d2d0ce] dark:hover:bg-[#323130] dark:hover:text-white"
      } ${dragging ? "opacity-50" : ""} ${
        dragOver ? "ring-2 ring-[#2564cf]/40 ring-inset" : ""
      }`}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", list.id);
        onDragStart();
      }}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        onDragOver();
      }}
      onDrop={(event) => {
        event.preventDefault();
        onDrop(event.dataTransfer.getData("text/plain"));
      }}
      onDragEnd={onDragEnd}
    >
      <button
        className="flex min-h-[42px] min-w-0 flex-1 items-center gap-2.5 px-2.5 py-0 text-left text-sm"
        onClick={onSelect}
        aria-current={active ? "page" : undefined}
      >
        <GripVertical
          className="size-3.5 flex-none cursor-grab text-[#b1b3ae] opacity-0 group-hover:opacity-100 max-md:opacity-100"
          aria-hidden="true"
        />
        <ListChecks className="size-[17px] flex-none" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">{list.name}</span>
        {isDefault && (
          <span
            className="flex-none rounded bg-[#e5efff] px-1.5 py-0.5 text-[9px] font-semibold text-[#2564cf] dark:bg-[#263b5e] dark:text-[#69a7ff]"
            title="Default list"
          >
            Default
          </span>
        )}
        {list.role !== "owner" && (
          <span title={`Shared list · ${list.role}`} aria-label={`Shared list, ${list.role}`}>
            <Users className="size-4 flex-none text-[#797775] dark:text-[#a19f9d]" aria-hidden="true" />
          </span>
        )}
      </button>

      <button
        className={`mr-1 grid size-8 flex-none place-items-center rounded-sm text-[#797775] opacity-0 hover:bg-black/5 focus-visible:opacity-100 group-hover:opacity-100 max-md:opacity-100 dark:text-[#c8c6c4] dark:hover:bg-white/10 ${
          menuOpen ? "opacity-100" : ""
        }`}
        onClick={(event) => {
          event.stopPropagation();
          onToggleMenu();
        }}
        aria-label={`Actions for ${list.name}`}
        aria-expanded={menuOpen}
      >
        <MoreHorizontal className="size-4" aria-hidden="true" />
      </button>

      {menuOpen && (
        <>
          <button
            className="fixed inset-0 z-10 cursor-default"
            aria-label="Close list menu"
            onClick={onCloseMenu}
          />
          <div
            className={`absolute right-1 z-20 w-44 rounded-sm border border-[#e1dfdd] bg-white py-1 text-[#323130] shadow-lg dark:border-[#3b3a39] dark:bg-[#292929] dark:text-[#f3f2f1] ${
              openMenuUp ? "bottom-9" : "top-9"
            }`}
          >
            <MenuItem icon={<Pencil className="size-4" />} label="Rename" onClick={onRename} />
            {!isDefault && (
              <MenuItem icon={<Star className="size-4" />} label="Set as default" onClick={onSetDefault} />
            )}
            <MenuItem
              icon={<ArrowUp className="size-4" />}
              label="Move up"
              onClick={onMoveUp}
              disabled={!canMoveUp}
            />
            <MenuItem
              icon={<ArrowDown className="size-4" />}
              label="Move down"
              onClick={onMoveDown}
              disabled={!canMoveDown}
            />
            <div className="my-1 border-t border-[#e1dfdd] dark:border-[#3b3a39]" />
            <MenuItem
              icon={<Trash2 className="size-4" />}
              label="Delete"
              onClick={onDelete}
              destructive
            />
          </div>
        </>
      )}
    </div>
  );
}

function MenuItem({
  icon,
  label,
  onClick,
  disabled = false,
  destructive = false,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  destructive?: boolean;
}) {
  return (
    <button
      className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs hover:bg-[#f3f2f1] disabled:cursor-default disabled:opacity-40 dark:hover:bg-[#323130] ${
        destructive ? "text-[#a65349]" : ""
      }`}
      onClick={onClick}
      disabled={disabled}
    >
      <span aria-hidden="true">{icon}</span>
      {label}
    </button>
  );
}

function ListNameDialog({
  title,
  submitLabel,
  initialValue,
  onSubmit,
  onClose,
}: {
  title: string;
  submitLabel: string;
  initialValue: string;
  onSubmit: (name: string) => Promise<void>;
  onClose: () => void;
}) {
  const [value, setValue] = useState(initialValue);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const name = value.trim();

    if (!name) {
      setError("Enter a list name.");
      return;
    }

    setBusy(true);
    setError(null);

    try {
      await onSubmit(name);
    } catch (submitError) {
      setError(formatApiError(submitError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4">
      <div
        className="w-full max-w-sm rounded-sm bg-white p-5 text-[#323130] shadow-xl dark:bg-[#292929] dark:text-[#f3f2f1]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="list-dialog-title"
      >
        <div className="flex items-center justify-between">
          <h2 id="list-dialog-title" className="text-lg font-semibold">
            {title}
          </h2>
          <button
            className="grid size-8 place-items-center rounded-sm hover:bg-[#f3f2f1] dark:hover:bg-[#323130]"
            onClick={onClose}
            aria-label="Close dialog"
            disabled={busy}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <label className="mt-4 block text-xs font-semibold text-[#797775] dark:text-[#c8c6c4]">
            List name
            <input
              className="mt-1.5 h-10 w-full rounded-sm border border-[#d2d0ce] bg-white px-3 text-sm text-[#323130] focus:border-[#2564cf] focus:outline-none focus:ring-2 focus:ring-[#2564cf]/20 dark:border-[#484644] dark:bg-[#1b1a19] dark:text-[#f3f2f1]"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              maxLength={200}
              autoFocus
              disabled={busy}
            />
          </label>

          {error && <p className="mt-2 text-xs text-[#a65349]">{error}</p>}

          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              className="min-h-9 rounded-sm border border-[#d2d0ce] px-3 text-xs font-semibold hover:bg-[#f3f2f1] dark:border-[#484644] dark:hover:bg-[#323130]"
              onClick={onClose}
              disabled={busy}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex min-h-9 items-center gap-2 rounded-sm bg-[#2564cf] px-4 text-xs font-semibold text-white hover:bg-[#1d4f9f] disabled:opacity-60"
              disabled={busy}
            >
              {busy && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
              {submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function DeleteListDialog({
  list,
  busy,
  onConfirm,
  onClose,
}: {
  list: ApiList;
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4">
      <div
        className="w-full max-w-sm rounded-sm bg-white p-5 text-[#323130] shadow-xl dark:bg-[#292929] dark:text-[#f3f2f1]"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-list-title"
      >
        <h2 id="delete-list-title" className="text-lg font-semibold">
          Delete “{list.name}”?
        </h2>
        <p className="mt-2 text-sm text-[#797775] dark:text-[#c8c6c4]">
          This permanently deletes the list and everything in it.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            className="min-h-9 rounded-sm border border-[#d2d0ce] px-3 text-xs font-semibold hover:bg-[#f3f2f1] dark:border-[#484644] dark:hover:bg-[#323130]"
            onClick={onClose}
            disabled={busy}
          >
            Cancel
          </button>
          <button
            className="flex min-h-9 items-center gap-2 rounded-sm bg-[#a65349] px-4 text-xs font-semibold text-white hover:bg-[#8e453d] disabled:opacity-60"
            onClick={onConfirm}
            disabled={busy}
          >
            {busy && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
            Delete list
          </button>
        </div>
      </div>
    </div>
  );
}
