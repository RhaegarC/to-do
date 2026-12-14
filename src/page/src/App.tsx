import type { AccountInfo } from "@azure/msal-browser";
import { useIsRestoring, useQueryClient } from "@tanstack/react-query";
import { useRegisterSW } from "virtual:pwa-register/react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Calendar,
  Check,
  CloudDownload,
  Download,
  FileJson,
  GripVertical,
  ListChecks,
  Loader2,
  LogOut,
  MoreHorizontal,
  Pencil,
  Plus,
  Search as SearchIcon,
  Star,
  Sun,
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
  completeTask,
  createStep,
  createTask,
  deleteStep,
  deleteTask,
  fetchTask,
  fetchTasks,
  fetchTaskSnapshot,
  reorderTask,
  updateStep,
  updateTask,
  type ApiStep,
  type ApiTask,
  type StepUpdate,
  type TaskUpdate,
} from "./api/tasks";
import {
  adminConsentUrl,
  apiBaseUrl,
  getApiToken,
  initializeAuth,
  isAuthConfigured,
  signIn,
  signOut,
} from "./auth/msal";
import { uuidv7 } from "../../shared/ids";
import { fetchView, addToMyDay, removeFromMyDay, type SmartView, type ViewResponse } from "./api/views";
import MembersDialog from "./MembersDialog";
import AttachmentPane from "./AttachmentPane";
import ImportDialog from "./ImportDialog";
import { fetchMyInvites, type PendingInvite } from "./api/invites";
import InvitePage from "./InvitePage";
import { searchTasks, type SearchResult, type SearchState } from "./api/search";
import { sortKeyBetween } from "../../shared/lists";
import {
  buildRecurrenceRule,
  parseRecurrenceRule,
  recurrenceSummary,
  type RecurrenceInput,
} from "../../shared/recurrence";
import {
  conflictLocalDraft,
  conflictTaskId,
  discardQueuedMutation,
  isOfflineWritable,
  reapplyQueuedMutation,
  type OfflineMutation,
} from "../../shared/offline";
import {
  acquireOfflineDrainLock,
  appendOfflineMutation,
  clearOfflineAuth,
  clearOfflineQueues,
  offlineQueueCount,
  purgeOfflineList,
  queuedListIds,
  readOfflineQueue,
  releaseOfflineDrainLock,
  replayOfflineQueue,
  replaceOfflineQueue,
  requestBackgroundSync,
  saveOfflineAuth,
} from "./offlineQueue";
import AccountDialog from "./AccountDialog";
import ConflictDialog, { type OfflineConflict } from "./ConflictDialog";
import ExportDialog from "./ExportDialog";
import { useDialogFocus } from "./useDialogFocus";
import { POLL_INTERVAL_MS, isIdle, nextPollDelay } from "../../shared/polling";
import { cacheKeys, clearPersistedCache, purgeListCache, readLastSynced, writeLastSynced } from "./query";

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
  killSwitch?: boolean;
};

type DialogState = { kind: "rename"; list: ApiList } | null;

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

type ViewGroupState = {
  key: string;
  label: string;
  taskIds: string[];
};

const smartViews: Array<{ id: SmartView; label: string; Icon: typeof Sun }> = [
  { id: "my-day", label: "My Day", Icon: Sun },
  { id: "planned", label: "Planned", Icon: Calendar },
  { id: "important", label: "Important", Icon: Star },
  { id: "tasks", label: "Tasks", Icon: ListChecks },
  { id: "completed", label: "Completed", Icon: Check },
];

function PwaBanner({
  message,
  actionLabel,
  onAction,
  onDismiss,
}: {
  message: string;
  actionLabel: string;
  onAction: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className="fixed inset-x-4 bottom-4 z-[70] mx-auto flex max-w-lg items-center gap-3 rounded-sm bg-[#323130] px-4 py-3 text-sm text-white shadow-2xl dark:bg-[#f3f2f1] dark:text-[#1b1a19]">
      <span className="min-w-0 flex-1">{message}</span>
      <button
        className="min-h-8 flex-none rounded-sm bg-[#2564cf] px-3 text-xs font-semibold text-white"
        onClick={onAction}
      >
        {actionLabel}
      </button>
      <button
        className="grid size-7 flex-none place-items-center rounded-sm hover:bg-white/15 dark:hover:bg-black/10"
        onClick={onDismiss}
        aria-label="Dismiss"
      >
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}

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

function sortTasks(tasks: ApiTask[]): ApiTask[] {
  return [...tasks].sort((left, right) => {
    if (left.sortKey !== right.sortKey) {
      return left.sortKey < right.sortKey ? -1 : 1;
    }

    return left.createdAt.localeCompare(right.createdAt);
  });
}

function sortSteps(steps: ApiStep[]): ApiStep[] {
  return [...steps].sort((left, right) => {
    if (left.sortKey !== right.sortKey) {
      return left.sortKey < right.sortKey ? -1 : 1;
    }

    return left.createdAt.localeCompare(right.createdAt);
  });
}

function formatDueDate(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const due = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const days = Math.round((due.getTime() - start.getTime()) / 86_400_000);

  if (days === 0) {
    return "Today";
  }

  if (days === 1) {
    return "Tomorrow";
  }

  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function isOverdue(value: string | null, completed: boolean): boolean {
  if (!value || completed) {
    return false;
  }

  return new Date(value).getTime() < Date.now();
}

function localTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

function formatLastSynced(value: string | null): string {
  if (!value) {
    return "not yet";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "not yet";
  }

  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function localDateValue(offsetDays = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

export default function App() {
  const queryClient = useQueryClient();
  const isRestoring = useIsRestoring();
  const [account, setAccount] = useState<AccountInfo | null>(null);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [lists, setLists] = useState<ApiList[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [offline, setOffline] = useState(() => !navigator.onLine);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW();
  const inviteToken = (() => {
    const match = window.location.pathname.match(/^\/invite\/([^/]+)$/);
    return match ? decodeURIComponent(match[1]) : sessionStorage.getItem("todo-invite-token");
  })();

  useEffect(() => {
    const handleOnline = () => {
      setOffline(false);
      setReloadKey((value) => value + 1);
    };
    const handleOffline = () => setOffline(true);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  useEffect(() => {
    const handleInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };

    window.addEventListener("beforeinstallprompt", handleInstallPrompt);

    return () => window.removeEventListener("beforeinstallprompt", handleInstallPrompt);
  }, []);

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
    if (!account || !apiBaseUrl || isRestoring || inviteToken) {
      return;
    }

    const accountKey = account.homeAccountId;
    const keys = cacheKeys(accountKey);
    const cachedMe = queryClient.getQueryData<MeResponse>(keys.me);
    const cachedLists = queryClient.getQueryData<ApiList[]>(keys.lists) ?? [];
    let active = true;

    if (offline) {
      if (cachedMe) {
        setMe(cachedMe);
        setToken(null);
        setLists(sortLists(cachedLists));
        setLastSyncedAt(readLastSynced(accountKey));
        setError(null);
      } else {
        setError("No saved data is available offline. Reconnect and try again.");
      }

      setLoading(false);
      return;
    }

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
        const nextLists = sortLists(await fetchLists(accessToken));

        if (active) {
          const now = new Date().toISOString();

          setToken(accessToken);
          setMe(meBody);
          setLists(nextLists);
          queryClient.setQueryData(keys.me, meBody);
          queryClient.setQueryData(keys.lists, nextLists);
          writeLastSynced(accountKey, now);
          setLastSyncedAt(now);
          setOffline(false);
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
  }, [account, inviteToken, isRestoring, offline, queryClient, reloadKey]);

  const consent = account?.tenantId && error ? adminConsentUrl(account.tenantId) : null;

  async function handleSignOut() {
    if (account) {
      await clearOfflineQueues(account.homeAccountId);
    }

    await clearPersistedCache();

    if (account) {
      await signOut(account);
    }

    setAccount(null);
    setMe(null);
    setToken(null);
    setLists([]);
    setLastSyncedAt(null);
  }

  const updateLists: Dispatch<SetStateAction<ApiList[]>> = (action) => {
    setLists((current) => {
      const next = typeof action === "function" ? action(current) : action;

      if (account) {
        queryClient.setQueryData(cacheKeys(account.homeAccountId).lists, next);
      }

      return next;
    });
  };

  function markSynced() {
    if (!account) {
      return;
    }

    const now = new Date().toISOString();
    writeLastSynced(account.homeAccountId, now);
    setLastSyncedAt(now);
  }

  async function installApp() {
    if (!installPrompt) {
      return;
    }

    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;

    if (choice.outcome === "accepted") {
      setInstallPrompt(null);
    }
  }

  if (inviteToken) {
    return <InvitePage token={inviteToken} account={account} />;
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

  if (!me || (!token && !offline)) {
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

  const accountKey = account.homeAccountId;

  return (
    <>
      <Workspace
        account={account}
        me={me}
        token={token ?? ""}
        lists={lists}
        setLists={updateLists}
        accountKey={accountKey}
        offline={offline}
        lastSyncedAt={lastSyncedAt}
        onSynced={markSynced}
        installAvailable={Boolean(installPrompt)}
        onInstall={() => {
          installApp().catch(() => {
            // The install prompt can be dismissed by the browser.
          });
        }}
        onSignOut={() => {
          handleSignOut().catch(() => setError("Sign-out could not be completed."));
        }}
        onImported={() => setReloadKey((value) => value + 1)}
      />

      {needRefresh && (
        <PwaBanner
          message="A new version of ToDo is available. Saved offline changes will be kept."
          actionLabel="Reload"
          onAction={() => {
            void updateServiceWorker(true);
          }}
          onDismiss={() => setNeedRefresh(false)}
        />
      )}

      {offlineReady && (
        <PwaBanner
          message="ToDo is ready to open offline."
          actionLabel="Dismiss"
          onAction={() => setOfflineReady(false)}
          onDismiss={() => setOfflineReady(false)}
        />
      )}
    </>
  );
}

type WorkspaceProps = {
  account: AccountInfo;
  me: MeResponse;
  token: string;
  lists: ApiList[];
  setLists: Dispatch<SetStateAction<ApiList[]>>;
  accountKey: string;
  offline: boolean;
  lastSyncedAt: string | null;
  onSynced: () => void;
  installAvailable: boolean;
  onInstall: () => void;
  onSignOut: () => void;
  onImported: () => void;
};

function Workspace({
  account,
  me,
  token,
  lists,
  setLists,
  accountKey,
  offline,
  lastSyncedAt,
  onSynced,
  installAvailable,
  onInstall,
  onSignOut,
  onImported,
}: WorkspaceProps) {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(
    me.settings.defaultListId ?? lists[0]?.id ?? null,
  );
  const [activeView, setActiveView] = useState<SmartView | null>(() => {
    const view = new URLSearchParams(window.location.search).get("view");
    return smartViews.some((entry) => entry.id === view) ? (view as SmartView) : null;
  });
  const [focusNewTask, setFocusNewTask] = useState(
    () => new URLSearchParams(window.location.search).get("newTask") === "1",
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
  const [tasks, setTasksState] = useState<ApiTask[]>([]);
  const [tasksHydrated, setTasksHydrated] = useState(false);
  const taskEtagRef = useRef<string | null>(null);
  const [taskPollTick, setTaskPollTick] = useState(0);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [tasksLoading, setTasksLoading] = useState(false);
  const [tasksError, setTasksError] = useState<string | null>(null);
  const [newTask, setNewTask] = useState("");
  const [addingTask, setAddingTask] = useState(false);
  const [completedOpen, setCompletedOpen] = useState(true);
  const [taskToDelete, setTaskToDelete] = useState<ApiTask | null>(null);
  const [taskBusy, setTaskBusy] = useState(false);
  const [taskDraggingId, setTaskDraggingId] = useState<string | null>(null);
  const [taskDragOverId, setTaskDragOverId] = useState<string | null>(null);
  const [viewGroups, setViewGroups] = useState<ViewGroupState[]>([]);
  const [viewNextCursor, setViewNextCursor] = useState<string | null>(null);
  const [viewLoading, setViewLoading] = useState(false);
  const [viewError, setViewError] = useState<string | null>(null);
  const [myDayTaskIds, setMyDayTaskIds] = useState<Set<string>>(() => new Set());
  const [pendingInvites, setPendingInvites] = useState<PendingInvite[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchState, setSearchState] = useState<SearchState>("all");
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searchNextCursor, setSearchNextCursor] = useState<string | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [membersOpen, setMembersOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [queuedChanges, setQueuedChanges] = useState(0);
  const [syncingQueue, setSyncingQueue] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [conflict, setConflict] = useState<OfflineConflict | null>(null);
  const [conflictBusy, setConflictBusy] = useState(false);
  const drainingQueue = useRef(false);

  const selected = lists.find((list) => list.id === selectedId) ?? null;
  const defaultList = lists.find((list) => list.isDefault) ?? null;
  const selectedTask = tasks.find((task) => task.id === selectedTaskId) ?? null;
  const offlineWritable = isOfflineWritable(selected);
  const canWrite = Boolean(selected && !activeView && (!offline || offlineWritable));
  const selectedTaskCanWrite = Boolean(
    selectedTask && (!offline || (!activeView && offlineWritable)),
  );

  function setTasks(action: SetStateAction<ApiTask[]>) {
    setTasksState((current) => {
      const next = typeof action === "function" ? action(current) : action;

      if (tasksHydrated && selectedId && !activeView) {
        queryClient.setQueryData(cacheKeys(accountKey).tasks(selectedId), next);
      }

      return next;
    });
  }
  const openTasks = tasks.filter((task) => !task.completedAt);
  const completedTasks = tasks.filter((task) => task.completedAt);
  const activeViewLabel = smartViews.find((view) => view.id === activeView)?.label;
  const viewTaskById = new Map(tasks.map((task) => [task.id, task]));
  const viewEmptyTitle =
    activeView === "my-day"
      ? "Your day is clear"
      : activeView === "planned"
        ? "Nothing planned"
        : activeView === "important"
          ? "Nothing important"
          : activeView === "completed"
            ? "Nothing completed yet"
            : "No open tasks";
  const viewEmptyBody =
    activeView === "my-day"
      ? "Add tasks to My Day to plan what comes next."
      : activeView === "planned"
        ? "Tasks with due dates will appear here."
        : activeView === "important"
          ? "Star a task to mark it important."
          : activeView === "completed"
            ? "Completed tasks will appear here."
            : "Create a task in a list to see it here.";

  useEffect(() => {
    if (offline) {
      return;
    }

    let active = true;

    fetchMyInvites(token)
      .then((next) => {
        if (active) {
          setPendingInvites(next);
        }
      })
      .catch(() => {
        // Pending invites are advisory; do not block the workspace.
      });

    return () => {
      active = false;
    };
  }, [offline, token]);

  useEffect(() => {
    if (activeView || searchOpen) {
      return;
    }

    if (selectedId && lists.some((list) => list.id === selectedId)) {
      return;
    }

    const fallback =
      lists.find((list) => list.id === me.settings.defaultListId) ?? lists[0] ?? null;
    setSelectedId(fallback?.id ?? null);
  }, [activeView, lists, me.settings.defaultListId, searchOpen, selectedId]);

  useEffect(() => {
    let active = true;

    refreshQueuedCount(selectedId)
      .then(() => undefined)
      .catch(() => {
        if (active) {
          setQueuedChanges(0);
        }
      });

    return () => {
      active = false;
    };
  }, [accountKey, selectedId, offline]);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) {
      return;
    }

    const handleMessage = (event: MessageEvent) => {
      if (event.data?.type === "todo-offline-synced") {
        setSyncNotice(null);
        void refreshQueuedCount();
        setTaskPollTick((value) => value + 1);
        onSynced();
        onImported();
      }
    };

    navigator.serviceWorker.addEventListener("message", handleMessage);

    return () => {
      navigator.serviceWorker.removeEventListener("message", handleMessage);
    };
  }, [onImported, onSynced]);

  useEffect(() => {
    if (offline || !token) {
      return;
    }

    void drainQueues();

    const handleFocus = () => {
      void drainQueues();
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void drainQueues();
      }
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [accountKey, offline, selectedId, token]);

  useEffect(() => {
    if (activeView || searchOpen || !selectedId) {
      setTasks([]);
      setSelectedTaskId(null);
      setTasksError(null);
      setTasksLoading(false);
      return;
    }

    const cacheKey = cacheKeys(accountKey).tasks(selectedId);

    setTasksState([]);
    setTasksHydrated(false);
    taskEtagRef.current = null;
    setSelectedTaskId(null);
    setTasksError(null);

    if (offline) {
      const cached = queryClient.getQueryData<ApiTask[]>(cacheKey);

      setTasksState(cached ? sortTasks(cached) : []);
      setTasksHydrated(true);
      setTasksLoading(false);
      return;
    }

    let active = true;

    setTasksLoading(true);

    fetchTaskSnapshot(token, selectedId)
      .then((snapshot) => {
        if (active && !snapshot.notModified) {
          const sorted = sortTasks(snapshot.tasks);

          taskEtagRef.current = snapshot.etag;
          setTasksState(sorted);
          setTasksHydrated(true);
          queryClient.setQueryData(cacheKey, sorted);
          onSynced();
        }
      })
      .catch((error) => {
        if (active) {
          const cached = queryClient.getQueryData<ApiTask[]>(cacheKey);

          if (cached) {
            setTasksState(sortTasks(cached));
            setTasksHydrated(true);
            setTasksError("Showing saved data. Reconnect to refresh.");
          } else {
            setTasksError(formatApiError(error));
          }

          if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
            purgeListCache(accountKey, selectedId);

            if (error.status === 404) {
              setLists((current) => current.filter((entry) => entry.id !== selectedId));
              setSelectedId(null);
            }
          }
        }
      })
      .finally(() => {
        if (active) {
          setTasksLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [accountKey, activeView, offline, queryClient, searchOpen, selectedId, token]);

  useEffect(() => {
    if (activeView || searchOpen || !selectedId || offline) {
      return;
    }

    let disposed = false;
    let timer: number | undefined;
    let polling = false;
    let failures = 0;
    let lastInteraction = Date.now();
    const cacheKey = cacheKeys(accountKey).tasks(selectedId);

    const clearTimer = () => {
      if (timer !== undefined) {
        window.clearTimeout(timer);
        timer = undefined;
      }
    };

    const schedule = (delay: number) => {
      clearTimer();

      if (
        disposed ||
        document.visibilityState !== "visible" ||
        isIdle(lastInteraction, Date.now())
      ) {
        return;
      }

      timer = window.setTimeout(() => {
        void poll();
      }, delay);
    };

    const poll = async () => {
      if (disposed || polling || document.visibilityState !== "visible") {
        return;
      }

      if (isIdle(lastInteraction, Date.now())) {
        return;
      }

      polling = true;

      try {
        const snapshot = await fetchTaskSnapshot(
          token,
          selectedId,
          taskEtagRef.current,
        );

        if (!disposed) {
          if (!snapshot.notModified) {
            const sorted = sortTasks(snapshot.tasks);

            setTasksState(sorted);
            setTasksHydrated(true);
            queryClient.setQueryData(cacheKey, sorted);
            onSynced();
            setTasksError(null);
          }

          if (snapshot.etag) {
            taskEtagRef.current = snapshot.etag;
          }

          failures = 0;
        }
      } catch (error) {
        if (!disposed) {
          failures += 1;
          setTasksError(formatApiError(error));
        }
      } finally {
        polling = false;

        if (!disposed) {
          schedule(nextPollDelay(failures));
        }
      }
    };

    const kick = () => {
      lastInteraction = Date.now();
      void poll();
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        kick();
      } else {
        clearTimer();
      }
    };
    const onInteraction = () => {
      lastInteraction = Date.now();

      if (timer === undefined) {
        schedule(nextPollDelay(failures));
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", kick);
    window.addEventListener("pointerdown", onInteraction);
    window.addEventListener("keydown", onInteraction);
    schedule(taskPollTick > 0 ? 0 : POLL_INTERVAL_MS);

    return () => {
      disposed = true;
      clearTimer();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", kick);
      window.removeEventListener("pointerdown", onInteraction);
      window.removeEventListener("keydown", onInteraction);
    };
  }, [accountKey, activeView, offline, queryClient, searchOpen, selectedId, taskPollTick, token]);

  function applyViewResponse(
    response: Awaited<ReturnType<typeof fetchView>>,
    options: { append?: boolean; preserveSelection?: boolean } = {},
  ) {
    const flat = response.groups.flatMap((group) => group.tasks);

    setTasks((current) => (options.append ? [...current, ...flat] : flat));
    setViewGroups((current) => {
      const next = options.append ? [...current] : [];

      for (const group of response.groups) {
        const existing = next.find((entry) => entry.key === group.key);

        if (existing) {
          existing.taskIds = [...existing.taskIds, ...group.tasks.map((task) => task.id)];
        } else {
          next.push({
            key: group.key,
            label: group.label,
            taskIds: group.tasks.map((task) => task.id),
          });
        }
      }

      return next;
    });
    setViewNextCursor(response.nextCursor);

    if (response.view === "my-day" && !options.append) {
      setMyDayTaskIds(new Set(flat.map((task) => task.id)));
    }

    if (options.preserveSelection) {
      const ids = new Set(flat.map((task) => task.id));
      setSelectedTaskId((current) => (current && ids.has(current) ? current : null));
    } else {
      setSelectedTaskId(null);
    }
  }

  useEffect(() => {
    if (!activeView) {
      setViewGroups([]);
      setViewNextCursor(null);
      setViewError(null);
      setViewLoading(false);
      return;
    }

    const cacheKey = cacheKeys(accountKey).view(activeView);

    setTasksState([]);
    setTasksHydrated(false);
    setViewGroups([]);
    setViewNextCursor(null);
    setViewError(null);
    setSelectedTaskId(null);

    if (offline) {
      const cached = queryClient.getQueryData<ViewResponse>(cacheKey);

      if (cached) {
        applyViewResponse(cached);
      } else {
        setViewError("No saved data is available for this view offline.");
      }

      setViewLoading(false);
      return;
    }

    let active = true;

    setViewLoading(true);

    fetchView(token, activeView)
      .then((response) => {
        if (active) {
          applyViewResponse(response);
          queryClient.setQueryData(cacheKey, response);
          onSynced();
        }
      })
      .catch((error) => {
        if (active) {
          const cached = queryClient.getQueryData<ViewResponse>(cacheKey);

          if (cached) {
            applyViewResponse(cached);
            setViewError("Showing saved data. Reconnect to refresh.");
          } else {
            setViewError(formatApiError(error));
          }

          if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
            void refreshLists();
          }
        }
      })
      .finally(() => {
        if (active) {
          setViewLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [accountKey, activeView, offline, queryClient, token]);

  useEffect(() => {
    if (!searchOpen) {
      setSearchResults([]);
      setSearchNextCursor(null);
      setSearchError(null);
      setSearchLoading(false);
      return;
    }

    const query = searchQuery.trim();

    if (query.length < 2) {
      setSearchResults([]);
      setSearchNextCursor(null);
      setSearchError(null);
      setSearchLoading(false);
      return;
    }

    let active = true;
    const timer = window.setTimeout(() => {
      setSearchLoading(true);
      setSearchError(null);

      searchTasks(token, query, searchState)
        .then((response) => {
          if (active) {
            setSearchResults(response.results);
            setSearchNextCursor(response.nextCursor);
          }
        })
        .catch((error) => {
          if (active) {
            setSearchError(formatApiError(error));
          }
        })
        .finally(() => {
          if (active) {
            setSearchLoading(false);
          }
        });
    }, 250);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [searchOpen, searchQuery, searchState, token]);

  async function loadMoreSearch() {
    const query = searchQuery.trim();

    if (!query || !searchNextCursor) {
      return;
    }

    setSearchLoading(true);
    try {
      const response = await searchTasks(token, query, searchState, searchNextCursor);
      setSearchResults((current) => [...current, ...response.results]);
      setSearchNextCursor(response.nextCursor);
    } catch (error) {
      setSearchError(formatApiError(error));
    } finally {
      setSearchLoading(false);
    }
  }

  async function refreshActiveView() {
    if (!activeView) {
      return;
    }

    try {
      const response = await fetchView(token, activeView);

      applyViewResponse(response, { preserveSelection: true });
      queryClient.setQueryData(cacheKeys(accountKey).view(activeView), response);
      onSynced();
    } catch (error) {
      setViewError(formatApiError(error));
    }
  }

  async function loadMoreView() {
    if (!activeView || !viewNextCursor) {
      return;
    }

    setViewLoading(true);
    try {
      applyViewResponse(await fetchView(token, activeView, viewNextCursor), {
        append: true,
        preserveSelection: true,
      });
    } catch (error) {
      setViewError(formatApiError(error));
    } finally {
      setViewLoading(false);
    }
  }

  async function refreshLists() {
    try {
      setLists(sortLists(await fetchLists(token)));
    } catch (error) {
      setActionError(formatApiError(error));
    }
  }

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
      const id = uuidv7();
      const sortKey = sortKeyBetween(lists.at(-1)?.sortKey ?? null, null);

      if (offline) {
        const now = new Date().toISOString();
        const list: ApiList = {
          id,
          name: "Untitled list",
          sortKey,
          isDefault: lists.length === 0,
          role: "owner",
          memberCount: 1,
          version: 1,
          createdAt: now,
          updatedAt: now,
        };

        setLists((current) => sortLists([...current, list]));
        await enqueueOffline({
          id: uuidv7(),
          listId: id,
          queuedAt: now,
          kind: "create-list",
          list: {
            id,
            name: list.name,
            sortKey,
            isDefault: list.isDefault,
          },
        });
        setQueuedChanges(1);
        setSearchOpen(false);
        setActiveView(null);
        setSelectedId(id);
        setFocusListNameId(id);
        setSidebarOpen(false);
        return;
      }

      const created = await createList(token, "Untitled list", { id, sortKey });

      setLists((current) => sortLists([...current, created]));
      setSearchOpen(false);
      setActiveView(null);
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
    if (offline) {
      setActionError("You're offline. Reconnect to rename a list.");
      throw new Error("offline");
    }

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
    if (offline) {
      setActionError("You're offline. Reconnect to change the default list.");
      return;
    }

    await persistListUpdate(list, { expectedVersion: list.version, isDefault: true });
  }

  async function removeList(list: ApiList) {
    if (offline) {
      setActionError("You're offline. Reconnect to delete a list.");
      return;
    }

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
    if (offline || list.id === target.id) {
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

  function applyTask(updated: ApiTask) {
    setTasks((current) =>
      sortTasks(current.map((task) => (task.id === updated.id ? updated : task))),
    );
    setTaskPollTick((value) => value + 1);
  }

  function applyStep(taskId: string, updated: ApiStep) {
    setTasks((current) =>
      current.map((task) =>
        task.id === taskId
          ? {
              ...task,
              steps: sortSteps(
                task.steps.map((step) => (step.id === updated.id ? updated : step)),
              ),
            }
          : task,
      ),
    );
    setTaskPollTick((value) => value + 1);
  }

  async function refreshTasks() {
    if (!selectedId) {
      return;
    }

    try {
      const next = await fetchTasks(token, selectedId, "all");
      setTasks(sortTasks(next));
      setSelectedTaskId((current) =>
        current && next.some((task) => task.id === current) ? current : null,
      );
    } catch {
      // The visible error already describes the conflict.
    }
  }

  function handleTaskError(error: unknown) {
    setTasksError(formatApiError(error));

    if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
      if (selectedId) {
        purgeListCache(accountKey, selectedId);
        void purgeOfflineList(accountKey, selectedId);
      }
    }

    if (error instanceof ApiError && error.status === 409) {
      void refreshTasks();
    }
  }

  async function enqueueOffline(mutation: OfflineMutation) {
    await saveOfflineAuth(accountKey, token, apiBaseUrl ?? "");
    await appendOfflineMutation(accountKey, mutation);
    setQueuedChanges((current) => current + 1);
    void requestBackgroundSync();
  }

  async function refreshQueuedCount(listId: string | null = selectedId) {
    if (!listId) {
      setQueuedChanges(0);
      return;
    }

    setQueuedChanges(await offlineQueueCount(accountKey, listId));
  }

  async function executeOfflineMutation(mutation: OfflineMutation): Promise<void> {
    switch (mutation.kind) {
      case "create-list":
        await createList(token, mutation.list.name, {
          id: mutation.list.id,
          sortKey: mutation.list.sortKey,
          isDefault: mutation.list.isDefault,
        });
        return;
      case "create-task":
        await createTask(token, mutation.listId, {
          id: mutation.task.id,
          title: mutation.task.title,
          notes: mutation.task.notes,
          dueAt: mutation.task.dueAt,
          dueTimeZone: mutation.task.dueTimeZone,
          startAt: mutation.task.startAt,
          reminderAt: mutation.task.reminderAt,
          importance: mutation.task.importance,
          sortKey: mutation.task.sortKey,
        });
        return;
      case "update-task":
        await updateTask(token, mutation.taskId, {
          expectedVersion: mutation.expectedVersion,
          ...mutation.changes,
        } as TaskUpdate);
        return;
      case "reorder-task":
        await reorderTask(
          token,
          mutation.taskId,
          mutation.expectedVersion,
          mutation.sortKey,
        );
        return;
      case "complete-task":
        await completeTask(
          token,
          mutation.taskId,
          mutation.expectedVersion,
          mutation.completed,
        );
        return;
      case "delete-task":
        await deleteTask(token, mutation.taskId);
        return;
      case "create-step":
        await createStep(token, mutation.taskId, mutation.step.title, {
          id: mutation.step.id,
          sortKey: mutation.step.sortKey,
        });
        return;
      case "update-step":
        await updateStep(token, mutation.stepId, {
          expectedVersion: mutation.expectedVersion,
          ...mutation.changes,
        });
        return;
      case "delete-step":
        await deleteStep(token, mutation.stepId);
        return;
    }
  }

  async function drainQueues() {
    if (drainingQueue.current || offline || !token) {
      return;
    }

    drainingQueue.current = true;
    const lockOwner = crypto.randomUUID();
    const locked = await acquireOfflineDrainLock(accountKey, lockOwner);

    if (!locked) {
      drainingQueue.current = false;
      return;
    }

    try {
      const listIds = await queuedListIds(accountKey);

      if (!listIds.length) {
        setQueuedChanges(0);
        await clearOfflineAuth();
        return;
      }

      setSyncingQueue(true);
      setSyncNotice(null);
      let freshLists = await fetchLists(token);
      let blockedMessage: string | null = null;
      let conflictOpened = false;

      for (const listId of listIds) {
        const queue = await readOfflineQueue(accountKey, listId);

        if (!queue.length) {
          continue;
        }

        const list = freshLists.find((entry) => entry.id === listId);

        if (!list && queue[0]?.kind !== "create-list") {
          blockedMessage =
            "Saved changes belong to a list that is no longer available and could not sync.";
          continue;
        }

        if (list && !isOfflineWritable(list)) {
          blockedMessage =
            "A list with saved offline changes is now shared. Those changes could not sync.";
          continue;
        }

        const result = await replayOfflineQueue(
          accountKey,
          listId,
          executeOfflineMutation,
        );

        if (result.status === "blocked" || result.status === "retry") {
          blockedMessage = result.message;

          if (result.status === "retry") {
            break;
          }

          if (result.reason === "conflict" && result.mutation) {
            const mutation = result.mutation;
            const taskId = conflictTaskId(mutation);
            let serverTask: ApiTask | null = null;

            if (taskId) {
              try {
                serverTask = await fetchTask(token, taskId);
              } catch {
                serverTask = null;
              }
            }

            const serverStep =
              mutation.kind === "update-step" && serverTask
                ? serverTask.steps.find((step) => step.id === mutation.stepId) ?? null
                : null;

            setConflict({
              mutation,
              task: serverTask,
              step: serverStep,
              serverVersion:
                mutation.kind === "update-step"
                  ? serverStep?.version ?? null
                  : serverTask?.version ?? null,
              localDraft: conflictLocalDraft(mutation),
              listId,
            });
            blockedMessage = null;
            conflictOpened = true;
            break;
          }
        }
      }

      freshLists = await fetchLists(token);
      setLists(sortLists(freshLists));

      if (selectedId) {
        try {
          const next = await fetchTasks(token, selectedId, "all");
          setTasks(sortTasks(next));
        } catch {
          // The next online refresh will retry.
        }
      }

      onSynced();
      setTaskPollTick((value) => value + 1);
      setSyncNotice(conflictOpened ? null : blockedMessage);

      if (!conflictOpened && !(await queuedListIds(accountKey)).length) {
        await clearOfflineAuth();
      }

      await refreshQueuedCount();
    } catch {
      setSyncNotice("Saved changes are waiting for a connection.");
    } finally {
      await releaseOfflineDrainLock(accountKey, lockOwner);
      setSyncingQueue(false);
      drainingQueue.current = false;
    }
  }

  async function reapplyConflict() {
    if (!conflict || conflict.serverVersion === null) {
      return;
    }

    setConflictBusy(true);

    try {
      const queue = await readOfflineQueue(accountKey, conflict.listId);
      await replaceOfflineQueue(
        accountKey,
        conflict.listId,
        reapplyQueuedMutation(queue, conflict.mutation.id, conflict.serverVersion),
      );
      setConflict(null);
      setSyncNotice("Re-applying your saved change…");
      await drainQueues();
    } catch {
      setSyncNotice("The saved change could not be re-applied.");
    } finally {
      setConflictBusy(false);
    }
  }

  async function discardConflict() {
    if (!conflict) {
      return;
    }

    setConflictBusy(true);

    try {
      const queue = await readOfflineQueue(accountKey, conflict.listId);
      await replaceOfflineQueue(
        accountKey,
        conflict.listId,
        discardQueuedMutation(queue, conflict.mutation.id),
      );
      setConflict(null);
      setSyncNotice("Saved change discarded.");
      await refreshQueuedCount();
      await drainQueues();
    } catch {
      setSyncNotice("The saved change could not be discarded.");
    } finally {
      setConflictBusy(false);
    }
  }

  async function patchTask(task: ApiTask, update: Omit<TaskUpdate, "expectedVersion">) {
    if (offline) {
      if (!offlineWritable) {
        throw new Error("This list is read-only offline.");
      }

      const now = new Date().toISOString();
      const { recurrence, ...fields } = update;
      const updated: ApiTask = {
        ...task,
        ...fields,
        recurrenceRule:
          recurrence === undefined
            ? task.recurrenceRule
            : recurrence
              ? buildRecurrenceRule(recurrence)
              : null,
        version: task.version + 1,
        updatedAt: now,
      };

      applyTask(updated);
      await enqueueOffline({
        id: uuidv7(),
        listId: task.listId,
        queuedAt: now,
        kind: "update-task",
        taskId: task.id,
        expectedVersion: task.version,
        changes: update,
      });
      return updated;
    }

    try {
      const updated = await updateTask(token, task.id, {
        expectedVersion: task.version,
        ...update,
      });
      applyTask(updated);
      if (activeView) {
        void refreshActiveView();
      }
      return updated;
    } catch (error) {
      handleTaskError(error);
      throw error;
    }
  }

  async function toggleTaskComplete(task: ApiTask) {
    if (offline) {
      if (!offlineWritable) {
        return;
      }

      const now = new Date().toISOString();
      const completed = !task.completedAt;
      const updated: ApiTask = {
        ...task,
        completedAt: completed ? now : null,
        completedBy: completed ? me.user.id : null,
        version: task.version + 1,
        updatedAt: now,
      };

      applyTask(updated);
      await enqueueOffline({
        id: uuidv7(),
        listId: task.listId,
        queuedAt: now,
        kind: "complete-task",
        taskId: task.id,
        expectedVersion: task.version,
        completed,
      });
      return;
    }

    try {
      const updated = await completeTask(
        token,
        task.id,
        task.version,
        !task.completedAt,
      );
      applyTask(updated);
      if (!updated.completedAt) {
        setCompletedOpen(true);
      }
      if (activeView) {
        void refreshActiveView();
      }
    } catch (error) {
      handleTaskError(error);
    }
  }

  async function toggleTaskImportant(task: ApiTask) {
    try {
      await patchTask(task, {
        importance: task.importance === "high" ? "normal" : "high",
      });
    } catch {
      // The error banner is set by patchTask.
    }
  }

  async function toggleMyDay(task: ApiTask) {
    if (offline) {
      setTasksError("You're offline. My Day changes need a connection.");
      return;
    }

    const inMyDay = myDayTaskIds.has(task.id);

    try {
      if (inMyDay) {
        await removeFromMyDay(token, task.id);
      } else {
        await addToMyDay(token, task.id);
      }

      setMyDayTaskIds((current) => {
        const next = new Set(current);
        if (inMyDay) {
          next.delete(task.id);
        } else {
          next.add(task.id);
        }
        return next;
      });

      setTaskPollTick((value) => value + 1);

      if (activeView === "my-day") {
        await refreshActiveView();
      }
    } catch (error) {
      handleTaskError(error);
    }
  }

  async function addTask(event: FormEvent) {
    event.preventDefault();

    const title = newTask.trim();

    if (!title || !selected || !canWrite) {
      return;
    }

    setAddingTask(true);
    setTasksError(null);

    try {
      if (offline) {
        const now = new Date().toISOString();
        const id = uuidv7();
        const sortKey = sortKeyBetween(tasks.at(-1)?.sortKey ?? null, null);
        const created: ApiTask = {
          id,
          listId: selected.id,
          title,
          notes: "",
          dueAt: null,
          dueTimeZone: null,
          startAt: null,
          reminderAt: null,
          importance: "normal",
          completedAt: null,
          completedBy: null,
          recurrenceRule: null,
          recurrenceTimeZone: null,
          seriesId: null,
          sortKey,
          version: 1,
          createdBy: me.user.id,
          createdAt: now,
          updatedAt: now,
          steps: [],
        };

        setTasks((current) => sortTasks([...current, created]));
        await enqueueOffline({
          id: uuidv7(),
          listId: selected.id,
          queuedAt: now,
          kind: "create-task",
          task: {
            id,
            title,
            notes: "",
            dueAt: null,
            dueTimeZone: null,
            startAt: null,
            reminderAt: null,
            importance: "normal",
            sortKey,
          },
        });
        setNewTask("");
        setSelectedTaskId(created.id);
        return;
      }

      const created = await createTask(token, selected.id, { id: uuidv7(), title });
      setTasks((current) => sortTasks([...current, created]));
      setNewTask("");
      setSelectedTaskId(created.id);
      setTaskPollTick((value) => value + 1);
    } catch (error) {
      handleTaskError(error);
    } finally {
      setAddingTask(false);
    }
  }

  async function removeTask(task: ApiTask) {
    setTaskBusy(true);
    setTasksError(null);

    try {
      if (offline) {
        if (!offlineWritable) {
          return;
        }

        const now = new Date().toISOString();

        setTasks((current) => current.filter((item) => item.id !== task.id));
        await enqueueOffline({
          id: uuidv7(),
          listId: task.listId,
          queuedAt: now,
          kind: "delete-task",
          taskId: task.id,
        });
        setTaskToDelete(null);
        if (selectedTaskId === task.id) {
          setSelectedTaskId(null);
        }
        return;
      }

      await deleteTask(token, task.id);
      setTasks((current) => current.filter((item) => item.id !== task.id));
      setTaskToDelete(null);
      setTaskPollTick((value) => value + 1);
      if (selectedTaskId === task.id) {
        setSelectedTaskId(null);
      }
      if (activeView) {
        void refreshActiveView();
      }
    } catch (error) {
      handleTaskError(error);
    } finally {
      setTaskBusy(false);
    }
  }

  function openSearch() {
    setSearchOpen(true);
    setMembersOpen(false);
    setActiveView(null);
    setSelectedId(null);
    setSelectedTaskId(null);
    setMenuId(null);
    setSidebarOpen(false);
  }

  async function reorderTasks(task: ApiTask, target: ApiTask) {
    if (task.id === target.id || !canWrite) {
      return;
    }

    const sourceIndex = tasks.findIndex((item) => item.id === task.id);
    const targetIndex = tasks.findIndex((item) => item.id === target.id);

    if (sourceIndex < 0 || targetIndex < 0) {
      return;
    }

    const remaining = tasks.filter((item) => item.id !== task.id);
    const targetInRemaining = remaining.findIndex((item) => item.id === target.id);
    const insertionIndex =
      sourceIndex < targetIndex ? targetInRemaining + 1 : targetInRemaining;
    const reordered = [...remaining];
    reordered.splice(insertionIndex, 0, task);
    const updatedIndex = reordered.findIndex((item) => item.id === task.id);
    const before = reordered[updatedIndex - 1]?.sortKey ?? null;
    const after = reordered[updatedIndex + 1]?.sortKey ?? null;
    const sortKey = sortKeyBetween(before, after);

    if (offline) {
      const now = new Date().toISOString();
      const updated: ApiTask = {
        ...task,
        sortKey,
        version: task.version + 1,
        updatedAt: now,
      };

      applyTask(updated);
      await enqueueOffline({
        id: uuidv7(),
        listId: task.listId,
        queuedAt: now,
        kind: "reorder-task",
        taskId: task.id,
        expectedVersion: task.version,
        sortKey,
      });
      return;
    }

    try {
      const updated = await reorderTask(
        token,
        task.id,
        task.version,
        sortKey,
      );
      applyTask(updated);
    } catch (error) {
      handleTaskError(error);
    }
  }

  async function addStep(task: ApiTask, title: string) {
    if (offline) {
      if (!offlineWritable) {
        throw new Error("This list is read-only offline.");
      }

      const now = new Date().toISOString();
      const created: ApiStep = {
        id: uuidv7(),
        taskId: task.id,
        title,
        isCompleted: false,
        sortKey: sortKeyBetween(task.steps.at(-1)?.sortKey ?? null, null),
        version: 1,
        createdAt: now,
        updatedAt: now,
      };

      setTasks((current) =>
        current.map((item) =>
          item.id === task.id
            ? { ...item, steps: sortSteps([...item.steps, created]) }
            : item,
        ),
      );
      await enqueueOffline({
        id: uuidv7(),
        listId: task.listId,
        queuedAt: now,
        kind: "create-step",
        taskId: task.id,
        step: {
          id: created.id,
          title,
          isCompleted: false,
          sortKey: created.sortKey,
        },
      });
      return created;
    }

    try {
      const created = await createStep(token, task.id, title);
      setTasks((current) =>
        current.map((item) =>
          item.id === task.id
            ? { ...item, steps: sortSteps([...item.steps, created]) }
            : item,
        ),
      );
      setTaskPollTick((value) => value + 1);
      return created;
    } catch (error) {
      handleTaskError(error);
      throw error;
    }
  }

  async function patchStep(
    task: ApiTask,
    step: ApiStep,
    update: Omit<StepUpdate, "expectedVersion">,
  ) {
    if (offline) {
      if (!offlineWritable) {
        throw new Error("This list is read-only offline.");
      }

      const now = new Date().toISOString();
      const updated: ApiStep = {
        ...step,
        ...update,
        version: step.version + 1,
        updatedAt: now,
      };

      applyStep(task.id, updated);
      await enqueueOffline({
        id: uuidv7(),
        listId: task.listId,
        queuedAt: now,
        kind: "update-step",
        taskId: task.id,
        stepId: step.id,
        expectedVersion: step.version,
        changes: update,
      });
      return updated;
    }

    try {
      const updated = await updateStep(token, step.id, {
        expectedVersion: step.version,
        ...update,
      });
      applyStep(task.id, updated);
      return updated;
    } catch (error) {
      handleTaskError(error);
      throw error;
    }
  }

  async function removeStep(task: ApiTask, step: ApiStep) {
    if (offline) {
      if (!offlineWritable) {
        return;
      }

      const now = new Date().toISOString();

      setTasks((current) =>
        current.map((item) =>
          item.id === task.id
            ? { ...item, steps: item.steps.filter((entry) => entry.id !== step.id) }
            : item,
        ),
      );
      await enqueueOffline({
        id: uuidv7(),
        listId: task.listId,
        queuedAt: now,
        kind: "delete-step",
        taskId: task.id,
        stepId: step.id,
      });
      return;
    }

    try {
      await deleteStep(token, step.id);
      setTasks((current) =>
        current.map((item) =>
          item.id === task.id
            ? { ...item, steps: item.steps.filter((entry) => entry.id !== step.id) }
            : item,
        ),
      );
      setTaskPollTick((value) => value + 1);
    } catch (error) {
      handleTaskError(error);
    }
  }

  async function reorderSteps(task: ApiTask, step: ApiStep, target: ApiStep) {
    if (step.id === target.id) {
      return;
    }

    const sourceIndex = task.steps.findIndex((item) => item.id === step.id);
    const targetIndex = task.steps.findIndex((item) => item.id === target.id);

    if (sourceIndex < 0 || targetIndex < 0) {
      return;
    }

    const remaining = task.steps.filter((item) => item.id !== step.id);
    const targetInRemaining = remaining.findIndex((item) => item.id === target.id);
    const insertionIndex =
      sourceIndex < targetIndex ? targetInRemaining + 1 : targetInRemaining;
    const reordered = [...remaining];
    reordered.splice(insertionIndex, 0, step);
    const updatedIndex = reordered.findIndex((item) => item.id === step.id);
    const before = reordered[updatedIndex - 1]?.sortKey ?? null;
    const after = reordered[updatedIndex + 1]?.sortKey ?? null;

    try {
      await patchStep(task, step, { sortKey: sortKeyBetween(before, after) });
    } catch {
      // The error banner is set by patchStep.
    }
  }

  return (
    <main
      className={`grid h-dvh grid-cols-[280px_minmax(420px,1fr)] overflow-hidden bg-[#f3f2f1] text-[#323130] max-[1100px]:grid-cols-[230px_minmax(400px,1fr)] max-md:block dark:bg-[#1b1a19] dark:text-[#f3f2f1] ${
        selectedTask ? "min-[1101px]:grid-cols-[280px_minmax(420px,1fr)_450px]" : ""
      }`}
    >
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
            onClick={() => {
              setSidebarOpen(false);
              setImportOpen(false);
              setExportOpen(false);
              setAccountOpen(true);
            }}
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
            className={`grid size-9 place-items-center rounded-sm hover:bg-[#e5efff] hover:text-[#2564cf] dark:hover:bg-[#263b5e] ${
              searchOpen
                ? "text-[#2564cf] dark:text-[#69a7ff]"
                : "text-[#605e5c] dark:text-[#c8c6c4]"
            }`}
            onClick={openSearch}
            disabled={offline}
            aria-label="Search tasks"
            title="Search tasks"
          >
            <SearchIcon className="size-[18px]" aria-hidden="true" />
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

        <nav
          className="mt-4 border-b border-[#e1dfdd] pb-3 dark:border-[#3b3a39]"
          aria-label="Smart views"
        >
          {smartViews.map(({ id, label, Icon }) => (
            <button
              key={id}
              className={`flex min-h-[38px] w-full items-center gap-2.5 rounded-sm px-2.5 text-left text-sm ${
                activeView === id
                  ? "bg-[#e5efff] font-semibold text-[#2564cf] dark:bg-[#263b5e] dark:text-[#69a7ff]"
                  : "text-[#5d625c] hover:bg-[#edebe9] hover:text-[#323130] dark:text-[#d2d0ce] dark:hover:bg-[#323130] dark:hover:text-white"
              }`}
              onClick={() => {
                setSearchOpen(false);
                setActiveView(id);
                setSelectedId(null);
                setMembersOpen(false);
                setSelectedTaskId(null);
                setMenuId(null);
                setSidebarOpen(false);
              }}
              aria-current={activeView === id ? "page" : undefined}
            >
              <Icon className="size-[17px] flex-none" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        {pendingInvites.length > 0 && (
          <div className="mt-3 rounded-sm border border-[#c7dcfa] bg-[#e5efff] px-2.5 py-2 text-[#1d4f9f] dark:border-[#35598d] dark:bg-[#263b5e] dark:text-[#a9c9f7]">
            <p className="text-[10px] font-bold uppercase tracking-[0.08em]">
              Pending invitations
            </p>
            {pendingInvites.slice(0, 3).map((invite) => (
              <p key={invite.id} className="mt-1 truncate text-[11px]">
                {invite.listName} · {invite.inviterName}
              </p>
            ))}
            <p className="mt-1 text-[10px] opacity-80">Open your invite email to join.</p>
          </div>
        )}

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
              active={!activeView && selectedId === list.id}
              isDefault={list.isDefault}
              menuOpen={menuId === list.id}
              dragging={draggingId === list.id}
              dragOver={dragOverId === list.id}
              canMoveUp={index > 0}
              canMoveDown={index < lists.length - 1}
              openMenuUp={index >= lists.length - 3}
              readOnly={offline || list.role !== "owner"}
              onSelect={() => {
                setSearchOpen(false);
                setActiveView(null);
                setSelectedId(list.id);
                setSelectedTaskId(null);
                setMembersOpen(false);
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
          className="mt-3 flex w-full items-center gap-2.5 border-t border-[#e1dfdd] px-2.5 py-3 text-[13px] font-bold text-[#2564cf] hover:text-[#1d4f9f] disabled:cursor-not-allowed disabled:opacity-50 dark:border-[#3b3a39] dark:text-[#69a7ff]"
          onClick={() => {
            setAccountOpen(false);
            setExportOpen(false);
            setImportOpen(true);
          }}
          disabled={offline || Boolean(me.killSwitch)}
          title={
            me.killSwitch
              ? "Imports are temporarily paused"
              : offline
                ? "Connect to the internet to import"
                : undefined
          }
        >
          <CloudDownload className="size-[18px]" aria-hidden="true" />
          Import from Microsoft To Do
        </button>

        <button
          className="flex w-full items-center gap-2.5 border-t border-[#e1dfdd] px-2.5 py-3 text-[13px] font-bold text-[#2564cf] hover:text-[#1d4f9f] disabled:cursor-not-allowed disabled:opacity-50 dark:border-[#3b3a39] dark:text-[#69a7ff]"
          onClick={() => {
            setAccountOpen(false);
            setImportOpen(false);
            setExportOpen(true);
          }}
          disabled={offline}
          title={offline ? "Connect to the internet to export" : undefined}
        >
          <FileJson className="size-[18px]" aria-hidden="true" />
          Export data
        </button>

        {installAvailable && (
          <button
            className="mt-3 flex w-full items-center gap-2.5 border-t border-[#e1dfdd] px-2.5 py-3 text-[13px] font-bold text-[#2564cf] hover:text-[#1d4f9f] dark:border-[#3b3a39] dark:text-[#69a7ff]"
            onClick={onInstall}
          >
            <Download className="size-[18px]" aria-hidden="true" />
            Install app
          </button>
        )}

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
          {searchOpen ? (
            <>
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-white/70">
                  Search
                </p>
                <button
                  className="grid size-8 place-items-center rounded-sm text-white/80 hover:bg-white/15"
                  onClick={() => setSearchOpen(false)}
                  aria-label="Close search"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>
              <h1 className="mt-1 text-2xl font-semibold text-white drop-shadow-sm max-md:text-[34px]">
                Search
              </h1>
              <div className="mt-3 flex items-center gap-2">
                <div className="flex min-h-10 flex-1 items-center gap-2 rounded-sm bg-white/95 px-3 dark:bg-[#292929]">
                  <SearchIcon className="size-4 flex-none text-[#797775]" aria-hidden="true" />
                  <input
                    className="min-w-0 flex-1 bg-transparent text-sm text-[#323130] placeholder:text-[#868a83] dark:text-[#f3f2f1]"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Search tasks"
                    aria-label="Search tasks"
                    autoFocus
                    maxLength={100}
                  />
                </div>
                <select
                  className="h-10 rounded-sm border border-white/30 bg-white/95 px-2 text-xs text-[#323130] dark:bg-[#292929] dark:text-[#f3f2f1]"
                  value={searchState}
                  onChange={(event) => setSearchState(event.target.value as SearchState)}
                  aria-label="Filter search results"
                >
                  <option value="all">All</option>
                  <option value="open">Open</option>
                  <option value="completed">Completed</option>
                </select>
              </div>
            </>
          ) : (
            <>
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-white/70">
                {activeView ? "Smart view" : "Lists"}
              </p>
              {activeView ? (
                <h1 className="mt-1 text-2xl font-semibold text-white drop-shadow-sm max-md:text-[34px]">
                  {activeViewLabel}
                </h1>
              ) : selected ? (
                selected.role === "owner" ? (
                  <EditableListTitle
                    key={selected.id}
                    list={selected}
                    shouldFocus={focusListNameId === selected.id}
                    readOnly={offline}
                    onFocusHandled={() => setFocusListNameId(null)}
                    onSave={(name) => renameList(selected, name)}
                  />
                ) : (
                  <h1 className="mt-1 text-2xl font-semibold text-white drop-shadow-sm max-md:text-[34px]">
                    {selected.name}
                  </h1>
                )
              ) : (
                <h1 className="mt-1 text-2xl font-semibold text-white drop-shadow-sm max-md:text-[34px]">
                  Your lists
                </h1>
              )}
              <div className="mt-1 flex items-center justify-between gap-3">
                <p className="text-[13px] text-white/85">
                  {activeView
                    ? `${tasks.length} ${tasks.length === 1 ? "task" : "tasks"}`
                    : selected
                      ? selected.isDefault
                        ? "Default list"
                        : selected.role === "owner"
                          ? "Personal list"
                          : "Shared list"
                      : lists.length
                        ? "Choose a list to get started"
                        : "Create a list to get started"}
                </p>
                {selected && !activeView && !searchOpen && (
                  <button
                    className="flex min-h-8 flex-none items-center gap-1.5 rounded-sm bg-white/15 px-2.5 text-xs font-semibold text-white hover:bg-white/25 disabled:cursor-default disabled:opacity-50"
                    onClick={() => setMembersOpen(true)}
                    disabled={offline}
                  >
                    <Users className="size-4" aria-hidden="true" />
                    Members
                  </button>
                )}
              </div>
              {selected && !activeView && !searchOpen && (
                <p className="mt-1 text-[10px] text-white/60">
                  Last synced {formatLastSynced(lastSyncedAt)}
                </p>
              )}
            </>
          )}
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

          {tasksError && (
            <div
              className="mb-4 flex items-start justify-between gap-3 rounded-sm bg-[#a65349]/95 px-3 py-2.5 text-sm text-white shadow-sm"
              role="alert"
            >
              <span>{tasksError}</span>
              <button
                className="grid size-5 flex-none place-items-center rounded-sm hover:bg-white/15"
                onClick={() => setTasksError(null)}
                aria-label="Dismiss task error"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {!searchOpen && viewError && (
            <div
              className="mb-4 flex items-start justify-between gap-3 rounded-sm bg-[#a65349]/95 px-3 py-2.5 text-sm text-white shadow-sm"
              role="alert"
            >
              <span>{viewError}</span>
              <button
                className="grid size-5 flex-none place-items-center rounded-sm hover:bg-white/15"
                onClick={() => setViewError(null)}
                aria-label="Dismiss view error"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {me.killSwitch && (
            <div
              className="mb-4 flex items-start gap-2 rounded-sm border border-[#f2d9a6] bg-[#fff7e6]/95 px-3 py-2.5 text-xs text-[#7a5a12] shadow-sm dark:border-[#6b5526] dark:bg-[#3a2f19]/95 dark:text-[#f2d9a6]"
              role="status"
            >
              <AlertTriangle className="mt-0.5 size-4 flex-none" aria-hidden="true" />
              <span>
                Imports and uploads are temporarily paused. Your lists remain available for reading
                and editing.
              </span>
            </div>
          )}

          {offline && (
            <div className="mb-4 rounded-sm border border-[#e7c46a]/50 bg-[#fff4d6]/95 px-3 py-2.5 text-xs text-[#6b5200] shadow-sm dark:border-[#6b5a2a] dark:bg-[#3a321c]/95 dark:text-[#f3d98b]">
              <strong className="font-semibold">Offline.</strong> Showing saved data from{" "}
              {formatLastSynced(lastSyncedAt)}.{" "}
              {offlineWritable
                ? "Changes to this personal list are saved and will sync when you reconnect."
                : "Changes are disabled until you reconnect."}
              {queuedChanges > 0 && (
                <span className="mt-1 block font-semibold">
                  {queuedChanges} {queuedChanges === 1 ? "change" : "changes"} waiting to sync.
                </span>
              )}
            </div>
          )}

          {offline && selected && !offlineWritable && (
            <div className="mb-4 rounded-sm border border-[#c7dcfa] bg-[#e5efff]/95 px-3 py-2.5 text-xs text-[#1d4f9f] shadow-sm dark:border-[#35598d] dark:bg-[#263b5e]/95 dark:text-[#a9c9f7]">
              This list is read-only while you are offline because it is shared.
            </div>
          )}

          {!offline && (syncingQueue || syncNotice) && (
            <div
              className={`mb-4 flex items-start gap-2 rounded-sm border px-3 py-2.5 text-xs shadow-sm ${
                syncingQueue
                  ? "border-[#c7dcfa] bg-[#e5efff]/95 text-[#1d4f9f] dark:border-[#35598d] dark:bg-[#263b5e]/95 dark:text-[#a9c9f7]"
                  : "border-[#f2d9a6] bg-[#fff7e6] text-[#7a5a12] dark:border-[#6b5526] dark:bg-[#3a2f19] dark:text-[#f2d9a6]"
              }`}
              role="status"
            >
              {syncingQueue && (
                <Loader2 className="mt-0.5 size-3.5 flex-none animate-spin" aria-hidden="true" />
              )}
              <span>
                {syncingQueue ? "Syncing saved changes…" : syncNotice}
                {!syncingQueue && queuedChanges > 0 && (
                  <span className="mt-1 block font-semibold">
                    {queuedChanges} {queuedChanges === 1 ? "change is" : "changes are"} still
                    waiting.
                  </span>
                )}
              </span>
            </div>
          )}

          {!offline && !searchOpen && selected && selected.role !== "owner" && (
            <div className="mb-4 flex items-center gap-2 rounded-sm border border-[#c7dcfa] bg-[#e5efff]/95 px-3 py-2 text-xs text-[#1d4f9f] shadow-sm dark:border-[#35598d] dark:bg-[#263b5e]/95 dark:text-[#a9c9f7]">
              <Users className="size-4 flex-none" aria-hidden="true" />
              Shared list · you can edit all items
            </div>
          )}

          {searchOpen && (
            <div className="w-full">
              {searchError && (
                <div
                  className="mb-4 flex items-start justify-between gap-3 rounded-sm bg-[#a65349]/95 px-3 py-2.5 text-sm text-white shadow-sm"
                  role="alert"
                >
                  <span>{searchError}</span>
                  <button
                    className="grid size-5 flex-none place-items-center rounded-sm hover:bg-white/15"
                    onClick={() => setSearchError(null)}
                    aria-label="Dismiss search error"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}

              {searchQuery.trim().length < 2 && (
                <p className="mt-10 text-center text-sm text-white/75">
                  Type at least two characters to search your lists.
                </p>
              )}

              {searchQuery.trim().length >= 2 && searchLoading && searchResults.length === 0 && (
                <p className="flex items-center justify-center gap-2 py-10 text-xs text-white/75">
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  Searching…
                </p>
              )}

              {searchQuery.trim().length >= 2 &&
                !searchLoading &&
                !searchError &&
                searchResults.length === 0 && (
                  <div className="mx-auto mt-16 max-w-lg px-4 text-center text-white/90">
                    <span className="mx-auto grid size-[60px] place-items-center rounded-[19px] bg-[#e5efff] text-[#2564cf] dark:bg-[#263b5e] dark:text-[#69a7ff]">
                      <SearchIcon className="size-7" aria-hidden="true" />
                    </span>
                    <h2 className="mt-4 text-[19px] font-semibold">No results</h2>
                    <p className="mt-1 text-xs text-white/75">
                      Try a different title or note.
                    </p>
                  </div>
                )}

              {searchResults.map((result) => (
                <SearchResultRow key={result.id} result={result} />
              ))}

              {searchNextCursor && (
                <button
                  className="mx-auto mb-4 mt-3 block min-h-9 rounded-sm bg-white/95 px-4 text-xs font-semibold text-[#2564cf] shadow-sm disabled:opacity-60 dark:bg-[#292929] dark:text-[#69a7ff]"
                  onClick={() => {
                    void loadMoreSearch();
                  }}
                  disabled={searchLoading}
                >
                  {searchLoading ? "Loading…" : "Load more"}
                </button>
              )}
            </div>
          )}

          {!searchOpen && activeView && viewLoading && tasks.length === 0 && (
            <p className="flex items-center justify-center gap-2 py-10 text-xs text-white/75">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Loading {activeViewLabel?.toLowerCase()}…
            </p>
          )}

          {!searchOpen && activeView && !viewLoading && !viewError && viewGroups.length === 0 && (
            <div className="mx-auto mt-16 max-w-lg px-4 text-center text-white/90">
              <span className="mx-auto grid size-[60px] place-items-center rounded-[19px] bg-[#e5efff] text-[#2564cf] dark:bg-[#263b5e] dark:text-[#69a7ff]">
                <ListChecks className="size-7" aria-hidden="true" />
              </span>
              <h2 className="mt-4 text-[19px] font-semibold">{viewEmptyTitle}</h2>
              <p className="mt-1 text-xs text-white/75">{viewEmptyBody}</p>
            </div>
          )}

          {!searchOpen && activeView &&
            viewGroups.map((group) => (
              <div key={group.key} className="mb-4">
                <h2 className="mb-2 px-1 text-[11px] font-bold uppercase tracking-[0.08em] text-white/75">
                  {group.label}
                </h2>
                {group.taskIds.map((taskId) => {
                  const task = viewTaskById.get(taskId);
                  if (!task) {
                    return null;
                  }

                  return (
                    <TaskRow
                      key={task.id}
                      task={task}
                      selected={selectedTaskId === task.id}
                      canWrite={!offline && Boolean(task.listRole)}
                      sortable={false}
                      dragging={false}
                      dragOver={false}
                      onSelect={() => setSelectedTaskId(task.id)}
                      onToggleComplete={() => {
                        void toggleTaskComplete(task);
                      }}
                      onToggleImportant={() => {
                        void toggleTaskImportant(task);
                      }}
                      onDragStart={() => {}}
                      onDragOver={() => {}}
                      onDrop={() => {}}
                      onDragEnd={() => {}}
                    />
                  );
                })}
              </div>
            ))}

          {!searchOpen && activeView === "completed" && viewNextCursor && (
            <button
              className="mx-auto mb-4 block min-h-9 rounded-sm bg-white/95 px-4 text-xs font-semibold text-[#2564cf] shadow-sm disabled:opacity-60 dark:bg-[#292929] dark:text-[#69a7ff]"
              onClick={() => {
                void loadMoreView();
              }}
              disabled={viewLoading}
            >
              {viewLoading ? "Loading…" : "Load more"}
            </button>
          )}

          {!searchOpen && !selected && !activeView && (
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

          {!searchOpen && selected && tasksLoading && (
            <p className="flex items-center justify-center gap-2 py-10 text-xs text-white/75">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Loading tasks…
            </p>
          )}

          {!searchOpen && selected && !tasksLoading && (
            <div className="w-full">
              {canWrite && openTasks.length > 1 && (
                <p className="sr-only">
                  Focus a task and press Alt+Up or Alt+Down to reorder it.
                </p>
              )}
              {openTasks.map((task, index) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  selected={selectedTaskId === task.id}
                  canWrite={canWrite}
                  dragging={taskDraggingId === task.id}
                  dragOver={taskDragOverId === task.id}
                  onSelect={() => setSelectedTaskId(task.id)}
                  onToggleComplete={() => {
                    void toggleTaskComplete(task);
                  }}
                  onToggleImportant={() => {
                    void toggleTaskImportant(task);
                  }}
                  onMoveUp={
                    index > 0
                      ? () => {
                          const target = openTasks[index - 1];
                          if (target) {
                            void reorderTasks(task, target);
                          }
                        }
                      : undefined
                  }
                  onMoveDown={
                    index < openTasks.length - 1
                      ? () => {
                          const target = openTasks[index + 1];
                          if (target) {
                            void reorderTasks(task, target);
                          }
                        }
                      : undefined
                  }
                  onDragStart={() => setTaskDraggingId(task.id)}
                  onDragOver={() => setTaskDragOverId(task.id)}
                  onDrop={(sourceId) => {
                    const source = tasks.find((item) => item.id === sourceId);
                    setTaskDraggingId(null);
                    setTaskDragOverId(null);
                    if (source) {
                      void reorderTasks(source, task);
                    }
                  }}
                  onDragEnd={() => {
                    setTaskDraggingId(null);
                    setTaskDragOverId(null);
                  }}
                />
              ))}

              {completedTasks.length > 0 && (
                <div className="mt-4">
                  <button
                    className="mb-2 flex items-center gap-2 rounded-sm bg-white/95 px-2.5 py-1.5 text-xs font-semibold text-[#323130] shadow-sm dark:bg-[#292929] dark:text-[#f3f2f1]"
                    onClick={() => setCompletedOpen((value) => !value)}
                    aria-expanded={completedOpen}
                  >
                    <span
                      className={`text-[#797775] transition-transform ${
                        completedOpen ? "rotate-90" : ""
                      }`}
                      aria-hidden="true"
                    >
                      ›
                    </span>
                    Completed
                    <span className="rounded bg-[#eff0ed] px-1.5 text-[9px] text-[#92958f] dark:bg-[#3b3a39] dark:text-[#d2d0ce]">
                      {completedTasks.length}
                    </span>
                  </button>

                  {completedOpen &&
                    completedTasks.map((task) => (
                      <TaskRow
                        key={task.id}
                        task={task}
                        selected={selectedTaskId === task.id}
                        canWrite={canWrite}
                        dragging={taskDraggingId === task.id}
                        dragOver={taskDragOverId === task.id}
                        onSelect={() => setSelectedTaskId(task.id)}
                        onToggleComplete={() => {
                          void toggleTaskComplete(task);
                        }}
                        onToggleImportant={() => {
                          void toggleTaskImportant(task);
                        }}
                        onDragStart={() => setTaskDraggingId(task.id)}
                        onDragOver={() => setTaskDragOverId(task.id)}
                        onDrop={(sourceId) => {
                          const source = tasks.find((item) => item.id === sourceId);
                          setTaskDraggingId(null);
                          setTaskDragOverId(null);
                          if (source) {
                            void reorderTasks(source, task);
                          }
                        }}
                        onDragEnd={() => {
                          setTaskDraggingId(null);
                          setTaskDragOverId(null);
                        }}
                      />
                    ))}
                </div>
              )}

              {defaultList && defaultList.id !== selected.id && (
                <p className="mt-4 text-center text-xs text-white/80">
                  Your default list is “{defaultList.name}”.
                </p>
              )}
            </div>
          )}
        </div>

        {selected && canWrite && !activeView && (
          <form
            className="relative z-10 mx-10 mb-5 flex min-h-[46px] items-center gap-2.5 rounded-sm bg-white/95 px-2.5 shadow-sm max-md:mx-3 max-md:mb-3 dark:bg-[#292929]"
            onSubmit={addTask}
          >
            {addingTask ? (
              <Loader2
                className="size-5 flex-none animate-spin text-[#2564cf]"
                aria-hidden="true"
              />
            ) : (
              <Plus className="size-5 flex-none text-[#2564cf]" aria-hidden="true" />
            )}
            <input
              className="min-w-0 flex-1 bg-transparent text-sm text-[#323130] placeholder:text-[#868a83] dark:text-[#f3f2f1]"
              value={newTask}
              onChange={(event) => setNewTask(event.target.value)}
              onFocus={() => setFocusNewTask(false)}
              placeholder="Add a task"
              aria-label="New task title"
              maxLength={1_000}
              disabled={addingTask}
              autoFocus={focusNewTask}
            />
          </form>
        )}
      </section>

      {selectedTask && (
        <TaskDetail
          task={selectedTask}
          listName={selectedTask.listName ?? selected?.name ?? activeViewLabel ?? "Tasks"}
          token={token}
          offline={offline}
          canWrite={selectedTaskCanWrite}
          killSwitch={Boolean(me.killSwitch)}
          myDay={myDayTaskIds.has(selectedTask.id)}
          myDayDisabled={offline}
          onClose={() => setSelectedTaskId(null)}
          onPatch={async (update) => {
            await patchTask(selectedTask, update);
          }}
          onToggleComplete={() => toggleTaskComplete(selectedTask)}
          onToggleImportant={() => toggleTaskImportant(selectedTask)}
          onToggleMyDay={() => toggleMyDay(selectedTask)}
          onDelete={() => setTaskToDelete(selectedTask)}
          onAddStep={(title) => addStep(selectedTask, title)}
          onUpdateStep={(step, update) => patchStep(selectedTask, step, update)}
          onDeleteStep={(step) => removeStep(selectedTask, step)}
          onReorderStep={(step, target) => reorderSteps(selectedTask, step, target)}
        />
      )}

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

      {membersOpen && selected && (
        <MembersDialog
          list={selected}
          token={token}
          currentUserId={me.user.id}
          onClose={() => setMembersOpen(false)}
          onRefreshLists={refreshLists}
          onLeft={() => {
            setLists((current) => current.filter((entry) => entry.id !== selected.id));
            setSelectedId(null);
            setMembersOpen(false);
          }}
        />
      )}

      {taskToDelete && (
        <DeleteTaskDialog
          task={taskToDelete}
          busy={taskBusy}
          onClose={() => setTaskToDelete(null)}
          onConfirm={() => removeTask(taskToDelete)}
        />
      )}

      {accountOpen && (
        <AccountDialog
          account={account}
          token={token}
          onClose={() => setAccountOpen(false)}
          onDeleted={() => {
            setAccountOpen(false);
            onSignOut();
          }}
          onChanged={onImported}
        />
      )}

      {importOpen && (
        <ImportDialog
          account={account}
          token={token}
          onClose={() => setImportOpen(false)}
          onImported={onImported}
        />
      )}

      {exportOpen && (
        <ExportDialog
          token={token}
          lists={lists}
          onClose={() => setExportOpen(false)}
        />
      )}

      {conflict && (
        <ConflictDialog
          conflict={conflict}
          busy={conflictBusy}
          onReapply={() => {
            void reapplyConflict();
          }}
          onDiscard={() => {
            void discardConflict();
          }}
          onClose={() => {
            setConflict(null);
            setSyncNotice("A saved change still needs review.");
          }}
        />
      )}
    </main>
  );
}

function EditableListTitle({
  list,
  shouldFocus,
  readOnly,
  onFocusHandled,
  onSave,
}: {
  list: ApiList;
  shouldFocus: boolean;
  readOnly: boolean;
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
      readOnly={readOnly}
      aria-label="List name"
      spellCheck={false}
    />
  );
}

type TaskRowProps = {
  task: ApiTask;
  selected: boolean;
  canWrite: boolean;
  sortable?: boolean;
  dragging: boolean;
  dragOver: boolean;
  onSelect: () => void;
  onToggleComplete: () => void;
  onToggleImportant: () => void;
  onDragStart: () => void;
  onDragOver: () => void;
  onDrop: (sourceId: string) => void;
  onDragEnd: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
};

function TaskRow({
  task,
  selected,
  canWrite,
  sortable = true,
  dragging,
  dragOver,
  onSelect,
  onToggleComplete,
  onToggleImportant,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  onMoveUp,
  onMoveDown,
}: TaskRowProps) {
  const completed = Boolean(task.completedAt);
  const completedSteps = task.steps.filter((step) => step.isCompleted).length;
  const important = task.importance === "high";
  const overdue = isOverdue(task.dueAt, completed);

  return (
    <article
      tabIndex={0}
      aria-label={`${task.title}${completed ? " (completed)" : ""}`}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) {
          return;
        }

        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect();
          return;
        }

        if (!canWrite || !sortable || !event.altKey) {
          return;
        }

        if (event.key === "ArrowUp" && onMoveUp) {
          event.preventDefault();
          onMoveUp();
        } else if (event.key === "ArrowDown" && onMoveDown) {
          event.preventDefault();
          onMoveDown();
        }
      }}
      className={`group relative mt-0.5 flex min-h-[50px] cursor-pointer items-center gap-3 rounded-sm border border-transparent bg-white px-2.5 py-1.5 shadow-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#2564cf] dark:bg-[#292929] ${
        selected
          ? "bg-[#eff6fc] shadow-[inset_3px_0_#2564cf,0_1px_3px_rgb(0_0_0/14%)] dark:bg-[#253b5c]"
          : "hover:bg-[#f8f8f8] dark:hover:bg-[#323130]"
      } ${dragging ? "opacity-50" : ""} ${dragOver ? "ring-2 ring-[#2564cf]/40" : ""}`}
      draggable={canWrite && sortable}
      onDragStart={(event) => {
        if (!canWrite || !sortable) {
          event.preventDefault();
          return;
        }
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", task.id);
        onDragStart();
      }}
      onDragOver={(event) => {
        event.preventDefault();
        onDragOver();
      }}
      onDrop={(event) => {
        event.preventDefault();
        onDrop(event.dataTransfer.getData("text/plain"));
      }}
      onDragEnd={onDragEnd}
      onClick={onSelect}
    >
      <button
        className={`grid size-[21px] flex-none place-items-center rounded-full border-[1.5px] ${
          completed
            ? "border-[#2564cf] bg-[#2564cf] text-white"
            : "border-[#9da19b] text-transparent hover:border-[#2564cf]"
        } disabled:cursor-default`}
        onClick={(event) => {
          event.stopPropagation();
          onToggleComplete();
        }}
        disabled={!canWrite}
        aria-label={completed ? "Mark incomplete" : "Mark complete"}
      >
        {completed && <Check className="size-3.5" aria-hidden="true" />}
      </button>

      <div className="min-w-0 flex-1">
        <strong
          className={`block truncate text-[16px] font-semibold ${
            completed
              ? "text-[#9a9d97] line-through dark:text-[#a19f9d]"
              : "text-[#343733] dark:text-[#f3f2f1]"
          }`}
        >
          {task.title}
        </strong>
        {(task.dueAt || task.steps.length > 0) && (
          <div className="mt-1 flex items-center gap-2 text-[10px] text-[#949790] dark:text-[#b3b0ad]">
            {task.dueAt && (
              <span
                className={`flex items-center gap-1 ${
                  overdue ? "text-[#b06152]" : ""
                }`}
              >
                <Calendar className="size-3" aria-hidden="true" />
                {formatDueDate(task.dueAt)}
              </span>
            )}
            {task.steps.length > 0 && (
              <span>
                {completedSteps} of {task.steps.length}
              </span>
            )}
          </div>
        )}
      </div>

      <button
        className={`grid size-8 flex-none place-items-center rounded-md ${
          important
            ? "text-[#ad8133]"
            : "text-[#b1b3ae] hover:bg-[#f5f1e6] hover:text-[#9a7b38]"
        } disabled:cursor-default`}
        onClick={(event) => {
          event.stopPropagation();
          onToggleImportant();
        }}
        disabled={!canWrite}
        aria-label={important ? "Remove importance" : "Mark important"}
      >
        <Star className="size-[18px]" fill={important ? "currentColor" : "none"} aria-hidden="true" />
      </button>

      {canWrite && sortable && (
        <GripVertical
          className="size-4 flex-none cursor-grab text-[#b1b3ae] opacity-0 group-hover:opacity-100"
          aria-hidden="true"
        />
      )}
    </article>
  );
}

function SearchResultRow({ result }: { result: SearchResult }) {
  const completed = Boolean(result.completedAt);

  return (
    <article className="mb-1.5 rounded-sm border border-transparent bg-white p-3 shadow-sm dark:bg-[#292929]">
      <div className="flex items-start justify-between gap-3">
        <strong
          className={`min-w-0 flex-1 truncate text-sm font-semibold ${
            completed
              ? "text-[#9a9d97] line-through dark:text-[#a19f9d]"
              : "text-[#343733] dark:text-[#f3f2f1]"
          }`}
        >
          {result.title}
        </strong>
        {result.importance === "high" && (
          <Star className="size-4 flex-none text-[#ad8133]" fill="currentColor" aria-hidden="true" />
        )}
      </div>
      <div className="mt-1 flex items-center gap-2 text-[11px] text-[#797775] dark:text-[#b3b0ad]">
        <span className="font-semibold text-[#2564cf] dark:text-[#69a7ff]">
          {result.listName}
        </span>
        {result.dueAt && (
          <>
            <span aria-hidden="true">·</span>
            <span className="flex items-center gap-1">
              <Calendar className="size-3" aria-hidden="true" />
              {formatDueDate(result.dueAt)}
            </span>
          </>
        )}
        {completed && (
          <>
            <span aria-hidden="true">·</span>
            <span>Completed</span>
          </>
        )}
      </div>
      <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-[#797775] dark:text-[#c8c6c4]">
        {result.snippet}
      </p>
    </article>
  );
}

type RepeatFrequency = "none" | "daily" | "weekly" | "monthly" | "yearly";

type RepeatDraft = {
  frequency: RepeatFrequency;
  interval: number;
  weekdays: number[];
  monthDay: number;
  month: number;
  endType: "never" | "onDate" | "after";
  endDate: string;
  endCount: number;
};

function repeatDraft(task: ApiTask): RepeatDraft {
  const parsed = task.recurrenceRule ? parseRecurrenceRule(task.recurrenceRule) : null;
  const due = task.dueAt ? new Date(task.dueAt) : null;

  return {
    frequency: parsed?.frequency ?? "none",
    interval: parsed?.interval ?? 1,
    weekdays:
      parsed?.weekdays.length
        ? parsed.weekdays
        : due
          ? [due.getUTCDay()]
          : [1],
    monthDay: parsed?.monthDay ?? (due ? due.getUTCDate() : 1),
    month: parsed?.month ?? (due ? due.getUTCMonth() + 1 : 1),
    endType: parsed?.count ? "after" : parsed?.until ? "onDate" : "never",
    endDate: parsed?.until
      ? `${parsed.until.slice(0, 4)}-${parsed.until.slice(4, 6)}-${parsed.until.slice(6, 8)}`
      : due
        ? due.toISOString().slice(0, 10)
        : "",
    endCount: parsed?.count ?? 10,
  };
}

type TaskDetailProps = {
  task: ApiTask;
  listName: string;
  token: string;
  offline: boolean;
  canWrite: boolean;
  killSwitch: boolean;
  myDay: boolean;
  myDayDisabled: boolean;
  onClose: () => void;
  onPatch: (update: Omit<TaskUpdate, "expectedVersion">) => Promise<void>;
  onToggleComplete: () => Promise<void>;
  onToggleImportant: () => Promise<void>;
  onToggleMyDay: () => Promise<void>;
  onDelete: () => void;
  onAddStep: (title: string) => Promise<ApiStep>;
  onUpdateStep: (
    step: ApiStep,
    update: Omit<StepUpdate, "expectedVersion">,
  ) => Promise<ApiStep>;
  onDeleteStep: (step: ApiStep) => Promise<void>;
  onReorderStep: (step: ApiStep, target: ApiStep) => Promise<void>;
};

function TaskDetail({
  task,
  listName,
  token,
  offline,
  canWrite,
  killSwitch,
  myDay,
  myDayDisabled,
  onClose,
  onPatch,
  onToggleComplete,
  onToggleImportant,
  onToggleMyDay,
  onDelete,
  onAddStep,
  onUpdateStep,
  onDeleteStep,
  onReorderStep,
}: TaskDetailProps) {
  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes);
  const [dueDate, setDueDate] = useState(task.dueAt?.slice(0, 10) ?? "");
  const [dueMenuOpen, setDueMenuOpen] = useState(false);
  const [pickingDate, setPickingDate] = useState(false);
  const [newStep, setNewStep] = useState("");
  const [repeat, setRepeat] = useState<RepeatDraft>(() => repeatDraft(task));
  const [repeatError, setRepeatError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const dateInputRef = useRef<HTMLInputElement>(null);
  const completed = Boolean(task.completedAt);
  const important = task.importance === "high";

  useEffect(() => {
    setTitle(task.title);
  }, [task.id, task.title]);

  useEffect(() => {
    setNotes(task.notes);
  }, [task.id, task.notes]);

  useEffect(() => {
    setDueDate(task.dueAt?.slice(0, 10) ?? "");
  }, [task.id, task.dueAt]);

  useEffect(() => {
    setRepeat(repeatDraft(task));
    setRepeatError(null);
  }, [task.id, task.recurrenceRule, task.dueAt]);

  useEffect(() => {
    if (!pickingDate) {
      return;
    }

    const input = dateInputRef.current;

    if (input) {
      input.focus();
      try {
        input.showPicker?.();
      } catch {
        // Browsers may block showPicker; the focused date input still works.
      }
    }
  }, [pickingDate]);

  async function commitTitle() {
    const next = title.trim();

    if (!next) {
      setTitle(task.title);
      return;
    }

    if (next === task.title || !canWrite) {
      setTitle(task.title);
      return;
    }

    setBusy(true);
    try {
      await onPatch({ title: next });
    } catch {
      setTitle(task.title);
    } finally {
      setBusy(false);
    }
  }

  async function commitNotes() {
    if (notes === task.notes || !canWrite) {
      return;
    }

    try {
      await onPatch({ notes });
    } catch {
      setNotes(task.notes);
    }
  }

  async function saveDueDate(value: string) {
    if (!canWrite) {
      return;
    }

    const next = value ? `${value}T00:00:00.000Z` : null;

    if (next === task.dueAt) {
      return;
    }

    try {
      await onPatch({
        dueAt: next,
        dueTimeZone: next ? localTimeZone() : null,
      });
    } catch {
      setDueDate(task.dueAt?.slice(0, 10) ?? "");
    }
  }

  function chooseDueDate(value: string) {
    setDueDate(value);
    setDueMenuOpen(false);
    setPickingDate(false);
    void saveDueDate(value);
  }

  const dueOptions = [
    { label: "Today", value: localDateValue(0) },
    { label: "Tomorrow", value: localDateValue(1) },
    { label: "Next Week", value: localDateValue(7) },
  ];

  async function saveRepeat() {
    if (!canWrite) {
      return;
    }

    if (repeat.frequency === "none") {
      setBusy(true);
      setRepeatError(null);
      try {
        await onPatch({ recurrence: null });
      } catch {
        setRepeatError("The repeat could not be removed.");
      } finally {
        setBusy(false);
      }
      return;
    }

    if (!task.dueAt) {
      setRepeatError("Add a due date before making this task repeat.");
      return;
    }

    const input: RecurrenceInput = {
      frequency: repeat.frequency,
      interval: repeat.interval,
      weekdays: repeat.frequency === "weekly" ? repeat.weekdays : undefined,
      monthDay:
        repeat.frequency === "monthly" || repeat.frequency === "yearly"
          ? repeat.monthDay
          : undefined,
      month: repeat.frequency === "yearly" ? repeat.month : undefined,
      end:
        repeat.endType === "after"
          ? { type: "after", count: repeat.endCount }
          : repeat.endType === "onDate"
            ? { type: "onDate", date: repeat.endDate }
            : { type: "never" },
    };

    setBusy(true);
    setRepeatError(null);
    try {
      await onPatch({ recurrence: input });
    } catch {
      setRepeatError("The repeat could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function submitStep(event: FormEvent) {
    event.preventDefault();
    const next = newStep.trim();

    if (!next || !canWrite || task.steps.length >= 200) {
      return;
    }

    setBusy(true);
    try {
      await onAddStep(next);
      setNewStep("");
    } catch {
      // The parent banner reports the failure.
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[450px] flex-col border-l border-[#e1dfdd] bg-[#f3f2f1] text-[#323130] shadow-2xl max-md:top-12 max-md:left-0 max-md:right-0 max-md:w-auto max-md:max-w-none max-md:overflow-x-hidden dark:border-[#3b3a39] dark:bg-[#202020] dark:text-[#f3f2f1] min-[1101px]:relative min-[1101px]:z-auto min-[1101px]:h-dvh min-[1101px]:w-auto min-[1101px]:max-w-none min-[1101px]:shadow-none">
      <header className="flex min-h-14 items-center justify-between gap-3 px-4">
        <button
          className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-[#2564cf] dark:text-[#69a7ff]"
          onClick={onClose}
        >
          <span className="text-2xl font-light leading-none" aria-hidden="true">
            ‹
          </span>
          <span className="truncate">{listName}</span>
        </button>
        <button
          className="grid size-8 flex-none place-items-center rounded-sm text-[#797775] hover:bg-[#e5efff] hover:text-[#2564cf] dark:text-[#c8c6c4] dark:hover:bg-[#263b5e]"
          onClick={onClose}
          aria-label="Close task"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto px-4 pb-8">
        <section className="rounded-sm border border-[#e7e9e4] bg-white p-4 shadow-sm dark:border-[#3b3a39] dark:bg-[#292929]">
          <div className="flex items-start gap-3">
            <button
              className={`mt-1 grid size-[21px] flex-none place-items-center rounded-full border-[1.5px] ${
                completed
                  ? "border-[#2564cf] bg-[#2564cf] text-white"
                  : "border-[#9da19b] text-transparent hover:border-[#2564cf]"
              } disabled:cursor-default`}
              onClick={() => {
                void onToggleComplete();
              }}
              disabled={!canWrite}
              aria-label={completed ? "Mark incomplete" : "Mark complete"}
            >
              {completed && <Check className="size-3.5" aria-hidden="true" />}
            </button>

            <input
              className="min-w-0 flex-1 bg-transparent text-lg font-semibold text-[#323130] dark:text-[#f3f2f1]"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              onBlur={() => {
                void commitTitle();
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  event.currentTarget.blur();
                }
              }}
              maxLength={1_000}
              readOnly={!canWrite}
              aria-label="Task title"
            />

            <button
              className={`grid size-8 flex-none place-items-center rounded-md ${
                important ? "text-[#ad8133]" : "text-[#b1b3ae] hover:text-[#9a7b38]"
              } disabled:cursor-default`}
              onClick={() => {
                void onToggleImportant();
              }}
              disabled={!canWrite}
              aria-label={important ? "Remove importance" : "Mark important"}
            >
              <Star
                className="size-5"
                fill={important ? "currentColor" : "none"}
                aria-hidden="true"
              />
            </button>
          </div>

          <div className="mt-3 space-y-0.5">
            {task.steps.map((step, index) => (
              <StepRow
                key={`${step.id}-${step.version}`}
                step={step}
                canWrite={canWrite}
                onToggle={() =>
                  onUpdateStep(step, { isCompleted: !step.isCompleted })
                }
                onRename={(next) => onUpdateStep(step, { title: next })}
                onDelete={() => onDeleteStep(step)}
                onReorder={(sourceId) => {
                  const source = task.steps.find((item) => item.id === sourceId);
                  if (source) {
                    void onReorderStep(source, step);
                  }
                }}
                onMoveUp={
                  index > 0
                    ? () => {
                        const target = task.steps[index - 1];
                        if (target) {
                          void onReorderStep(step, target);
                        }
                      }
                    : undefined
                }
                onMoveDown={
                  index < task.steps.length - 1
                    ? () => {
                        const target = task.steps[index + 1];
                        if (target) {
                          void onReorderStep(step, target);
                        }
                      }
                    : undefined
                }
              />
            ))}
          </div>

          {canWrite && task.steps.length < 200 && (
            <form className="mt-2 flex items-center gap-2 border-t border-[#e1dfdd] pt-2 dark:border-[#3b3a39]" onSubmit={submitStep}>
              <Plus className="size-4 flex-none text-[#2564cf]" aria-hidden="true" />
              <input
                className="min-w-0 flex-1 bg-transparent py-1 text-sm text-[#2564cf] placeholder:text-[#2564cf]/80"
                value={newStep}
                onChange={(event) => setNewStep(event.target.value)}
                placeholder="Add a step"
                aria-label="New step title"
                maxLength={500}
                disabled={busy}
              />
            </form>
          )}
        </section>

        <button
          type="button"
          className="mt-3 flex w-full items-center gap-3 rounded-sm border border-[#e7e9e4] bg-white p-4 text-left text-sm text-[#605e5c] shadow-sm disabled:cursor-default dark:border-[#3b3a39] dark:bg-[#292929] dark:text-[#d2d0ce]"
          onClick={() => {
            setDueMenuOpen(true);
            setPickingDate(false);
          }}
          disabled={!canWrite}
        >
          <Calendar className="size-5 flex-none" aria-hidden="true" />
          <span className="flex-1">
            {dueDate
              ? `Due ${formatDueDate(`${dueDate}T00:00:00.000Z`)}`
              : "Add Due Date"}
          </span>
        </button>

        <button
          type="button"
          className={`mt-3 flex w-full items-center gap-3 rounded-sm border p-4 text-left text-sm shadow-sm ${
            myDay
              ? "border-[#c7dcfa] bg-[#e5efff] text-[#2564cf] dark:border-[#35598d] dark:bg-[#263b5e] dark:text-[#69a7ff]"
              : "border-[#e7e9e4] bg-white text-[#605e5c] dark:border-[#3b3a39] dark:bg-[#292929] dark:text-[#d2d0ce]"
          }`}
          onClick={() => {
            void onToggleMyDay();
          }}
          disabled={myDayDisabled}
          aria-pressed={myDay}
        >
          <Sun className="size-5 flex-none" aria-hidden="true" />
          <span className="flex-1">
            {myDay ? "Remove from My Day" : "Add to My Day"}
          </span>
          {myDay && <Check className="size-4 flex-none" aria-hidden="true" />}
        </button>

        <section className="mt-3 rounded-sm border border-[#e7e9e4] bg-white p-4 shadow-sm dark:border-[#3b3a39] dark:bg-[#292929]">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold">Repeat</h3>
            {task.recurrenceRule && (
              <span className="truncate text-[10px] text-[#2564cf] dark:text-[#69a7ff]">
                {recurrenceSummary(task.recurrenceRule)}
              </span>
            )}
          </div>

          {canWrite ? (
            <>
              <select
                className="mt-2 h-9 w-full rounded-sm border border-[#d2d0ce] bg-transparent px-2 text-sm dark:border-[#484644] dark:bg-[#292929]"
                value={repeat.frequency}
                onChange={(event) =>
                  setRepeat((current) => ({
                    ...current,
                    frequency: event.target.value as RepeatFrequency,
                  }))
                }
                aria-label="Repeat frequency"
              >
                <option value="none">Does not repeat</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>

              {repeat.frequency !== "none" && (
                <>
                  <label className="mt-2 flex items-center gap-2 text-xs text-[#605e5c] dark:text-[#d2d0ce]">
                    Every
                    <input
                      className="h-8 w-16 rounded-sm border border-[#d2d0ce] bg-transparent px-2 dark:border-[#484644]"
                      type="number"
                      min={1}
                      max={365}
                      value={repeat.interval}
                      onChange={(event) =>
                        setRepeat((current) => ({
                          ...current,
                          interval: Math.max(1, Number(event.target.value) || 1),
                        }))
                      }
                      aria-label="Repeat interval"
                    />
                    {repeat.frequency === "daily"
                      ? "day(s)"
                      : repeat.frequency === "weekly"
                        ? "week(s)"
                        : repeat.frequency === "monthly"
                          ? "month(s)"
                          : "year(s)"}
                  </label>

                  {repeat.frequency === "weekly" && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(
                        (label, day) => {
                          const selected = repeat.weekdays.includes(day);
                          return (
                            <button
                              key={label}
                              type="button"
                              className={`min-h-7 rounded-sm border px-2 text-[10px] ${
                                selected
                                  ? "border-[#2564cf] bg-[#e5efff] text-[#2564cf]"
                                  : "border-[#d2d0ce] text-[#605e5c] dark:border-[#484644] dark:text-[#d2d0ce]"
                              }`}
                              onClick={() =>
                                setRepeat((current) => ({
                                  ...current,
                                  weekdays: selected
                                    ? current.weekdays.filter((value) => value !== day)
                                    : [...current.weekdays, day].sort(),
                                }))
                              }
                              aria-pressed={selected}
                            >
                              {label}
                            </button>
                          );
                        },
                      )}
                    </div>
                  )}

                  {repeat.frequency === "monthly" && (
                    <label className="mt-2 flex items-center gap-2 text-xs text-[#605e5c] dark:text-[#d2d0ce]">
                      Day
                      <input
                        className="h-8 w-16 rounded-sm border border-[#d2d0ce] bg-transparent px-2 dark:border-[#484644]"
                        type="number"
                        min={1}
                        max={31}
                        value={repeat.monthDay}
                        onChange={(event) =>
                          setRepeat((current) => ({
                            ...current,
                            monthDay: Math.min(31, Math.max(1, Number(event.target.value) || 1)),
                          }))
                        }
                        aria-label="Repeat day of month"
                      />
                    </label>
                  )}

                  {repeat.frequency === "yearly" && (
                    <div className="mt-2 flex items-center gap-2 text-xs text-[#605e5c] dark:text-[#d2d0ce]">
                      <select
                        className="h-8 rounded-sm border border-[#d2d0ce] bg-transparent px-2 dark:border-[#484644] dark:bg-[#292929]"
                        value={repeat.month}
                        onChange={(event) =>
                          setRepeat((current) => ({
                            ...current,
                            month: Number(event.target.value),
                          }))
                        }
                        aria-label="Repeat month"
                      >
                        {Array.from({ length: 12 }, (_, index) => (
                          <option key={index + 1} value={index + 1}>
                            {new Date(Date.UTC(2026, index, 1)).toLocaleDateString(undefined, {
                              month: "short",
                            })}
                          </option>
                        ))}
                      </select>
                      <input
                        className="h-8 w-16 rounded-sm border border-[#d2d0ce] bg-transparent px-2 dark:border-[#484644]"
                        type="number"
                        min={1}
                        max={31}
                        value={repeat.monthDay}
                        onChange={(event) =>
                          setRepeat((current) => ({
                            ...current,
                            monthDay: Math.min(31, Math.max(1, Number(event.target.value) || 1)),
                          }))
                        }
                        aria-label="Repeat day of month"
                      />
                    </div>
                  )}

                  <select
                    className="mt-2 h-8 w-full rounded-sm border border-[#d2d0ce] bg-transparent px-2 text-xs dark:border-[#484644] dark:bg-[#292929]"
                    value={repeat.endType}
                    onChange={(event) =>
                      setRepeat((current) => ({
                        ...current,
                        endType: event.target.value as RepeatDraft["endType"],
                      }))
                    }
                    aria-label="Repeat end condition"
                  >
                    <option value="never">Never ends</option>
                    <option value="onDate">Ends on date</option>
                    <option value="after">Ends after count</option>
                  </select>

                  {repeat.endType === "onDate" && (
                    <input
                      className="mt-2 h-8 w-full rounded-sm border border-[#d2d0ce] bg-transparent px-2 text-xs dark:border-[#484644]"
                      type="date"
                      value={repeat.endDate}
                      onChange={(event) =>
                        setRepeat((current) => ({
                          ...current,
                          endDate: event.target.value,
                        }))
                      }
                      aria-label="Repeat end date"
                    />
                  )}

                  {repeat.endType === "after" && (
                    <input
                      className="mt-2 h-8 w-full rounded-sm border border-[#d2d0ce] bg-transparent px-2 text-xs dark:border-[#484644]"
                      type="number"
                      min={1}
                      max={999}
                      value={repeat.endCount}
                      onChange={(event) =>
                        setRepeat((current) => ({
                          ...current,
                          endCount: Math.max(1, Number(event.target.value) || 1),
                        }))
                      }
                      aria-label="Repeat occurrence count"
                    />
                  )}

                  {!task.dueAt && (
                    <p className="mt-2 text-[10px] text-[#a65349]">
                      Add a due date before making this task repeat.
                    </p>
                  )}
                </>
              )}

              <button
                type="button"
                className="mt-3 min-h-8 rounded-sm bg-[#2564cf] px-3 text-xs font-semibold text-white disabled:opacity-60"
                onClick={() => {
                  void saveRepeat();
                }}
                disabled={busy}
              >
                Save repeat
              </button>
              {repeatError && <p className="mt-1 text-[10px] text-[#a65349]">{repeatError}</p>}
            </>
          ) : (
            <p className="mt-2 text-xs text-[#797775] dark:text-[#c8c6c4]">
              {task.recurrenceRule ? recurrenceSummary(task.recurrenceRule) : "Does not repeat"}
            </p>
          )}
        </section>

        <label className="mt-3 block rounded-sm border border-[#e7e9e4] bg-white p-4 shadow-sm dark:border-[#3b3a39] dark:bg-[#292929]">
          <span className="mb-2 block text-xs font-semibold text-[#797775] dark:text-[#c8c6c4]">
            Notes
          </span>
          <textarea
            className="min-h-[110px] w-full resize-none bg-transparent text-sm leading-relaxed text-[#555954] dark:text-[#d2d0ce]"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            onBlur={() => {
              void commitNotes();
            }}
            maxLength={100_000}
            readOnly={!canWrite}
            placeholder="Add note"
            aria-label="Task notes"
          />
        </label>

        {task.createdBy === null && (
          <p className="mt-3 px-1 text-[10px] text-[#797775] dark:text-[#a19f9d]">
            Created by Deleted user
          </p>
        )}
        {task.completedAt !== null && task.completedBy === null && (
          <p className="mt-1 px-1 text-[10px] text-[#797775] dark:text-[#a19f9d]">
            Completed by Deleted user
          </p>
        )}

        <AttachmentPane
          taskId={task.id}
          token={token}
          canWrite={canWrite}
          offline={offline}
          uploadsDisabled={killSwitch}
        />

        {canWrite && (
          <button
            className="mt-6 flex items-center gap-2 text-sm text-[#a65349] hover:text-[#8e453d]"
            onClick={onDelete}
          >
            <Trash2 className="size-4" aria-hidden="true" />
            Delete task
          </button>
        )}
      </div>

      {dueMenuOpen && (
        <div className="absolute inset-0 z-20">
          <button
            className="absolute inset-0 bg-black/25"
            onClick={() => {
              setDueMenuOpen(false);
              setPickingDate(false);
            }}
            aria-label="Close due date menu"
          />
          <div
            className="absolute inset-x-0 bottom-0 rounded-t-md border-t border-[#e1dfdd] bg-white p-2 shadow-2xl dark:border-[#3b3a39] dark:bg-[#292929]"
            role="menu"
            aria-label="Due date options"
          >
            <div className="flex items-center justify-between px-2 py-1">
              <p className="text-[10px] font-bold uppercase tracking-[0.09em] text-[#999c96]">
                Due date
              </p>
              <button
                className="grid size-7 place-items-center rounded-sm text-[#797775] hover:bg-[#f3f2f1] dark:text-[#c8c6c4] dark:hover:bg-[#323130]"
                onClick={() => {
                  setDueMenuOpen(false);
                  setPickingDate(false);
                }}
                aria-label="Close due date menu"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </div>

            {dueOptions.map((option) => (
              <button
                key={option.label}
                className="flex w-full items-center gap-3 rounded-sm px-3 py-2.5 text-left text-sm text-[#323130] hover:bg-[#f3f2f1] dark:text-[#f3f2f1] dark:hover:bg-[#323130]"
                role="menuitem"
                onClick={() => chooseDueDate(option.value)}
              >
                <Calendar className="size-4 flex-none text-[#797775]" aria-hidden="true" />
                {option.label}
              </button>
            ))}

            {!pickingDate ? (
              <button
                className="flex w-full items-center gap-3 rounded-sm px-3 py-2.5 text-left text-sm text-[#2564cf] hover:bg-[#e5efff] dark:text-[#69a7ff] dark:hover:bg-[#263b5e]"
                role="menuitem"
                onClick={() => setPickingDate(true)}
              >
                <Calendar className="size-4 flex-none" aria-hidden="true" />
                Pick a Date
              </button>
            ) : (
              <div className="px-2 pb-1 pt-2">
                <input
                  ref={dateInputRef}
                  className="h-10 w-full rounded-sm border border-[#d2d0ce] bg-white px-3 text-sm text-[#323130] dark:border-[#484644] dark:bg-[#1b1a19] dark:text-[#f3f2f1]"
                  type="date"
                  value={dueDate}
                  onChange={(event) => {
                    if (event.target.value) {
                      chooseDueDate(event.target.value);
                    }
                  }}
                  aria-label="Pick a due date"
                />
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}

function StepRow({
  step,
  canWrite,
  onToggle,
  onRename,
  onDelete,
  onReorder,
  onMoveUp,
  onMoveDown,
}: {
  step: ApiStep;
  canWrite: boolean;
  onToggle: () => Promise<ApiStep>;
  onRename: (title: string) => Promise<ApiStep>;
  onDelete: () => Promise<void>;
  onReorder: (sourceId: string) => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}) {
  const [title, setTitle] = useState(step.title);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setTitle(step.title);
  }, [step.id, step.title]);

  async function commit() {
    const next = title.trim();

    if (!next) {
      setTitle(step.title);
      return;
    }

    if (next === step.title) {
      return;
    }

    setBusy(true);
    try {
      await onRename(next);
    } catch {
      setTitle(step.title);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      tabIndex={0}
      aria-label={`Step: ${step.title}`}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget || !canWrite || !event.altKey) {
          return;
        }

        if (event.key === "ArrowUp" && onMoveUp) {
          event.preventDefault();
          onMoveUp();
        } else if (event.key === "ArrowDown" && onMoveDown) {
          event.preventDefault();
          onMoveDown();
        }
      }}
      className="group/step flex items-center gap-2 rounded-sm px-1 py-1 hover:bg-[#f7f7f7] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#2564cf] dark:hover:bg-[#323130]"
      draggable={canWrite}
      onDragStart={(event) => {
        if (!canWrite) {
          event.preventDefault();
          return;
        }
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", step.id);
      }}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        onReorder(event.dataTransfer.getData("text/plain"));
      }}
    >
      {canWrite && (
        <GripVertical
          className="size-3.5 flex-none cursor-grab text-[#b1b3ae] opacity-0 group-hover/step:opacity-100"
          aria-hidden="true"
        />
      )}
      <input
        type="checkbox"
        className="size-4 flex-none accent-[#2564cf]"
        checked={step.isCompleted}
        onChange={() => {
          void onToggle().catch(() => {
            // The parent banner reports the failure.
          });
        }}
        disabled={!canWrite}
        aria-label={step.isCompleted ? "Mark step incomplete" : "Mark step complete"}
      />
      <input
        className={`min-w-0 flex-1 bg-transparent text-sm ${
          step.isCompleted
            ? "text-[#a0a39d] line-through"
            : "text-[#5e625d] dark:text-[#d2d0ce]"
        }`}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        onBlur={() => {
          void commit();
        }}
        readOnly={!canWrite}
        maxLength={500}
        aria-label="Step title"
        disabled={busy}
      />
      {canWrite && (
        <button
          className="grid size-6 flex-none place-items-center rounded-sm text-[#b1b3ae] opacity-0 hover:bg-[#f6e9e7] hover:text-[#a65349] group-hover/step:opacity-100"
          onClick={() => {
            void onDelete();
          }}
          aria-label="Delete step"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function DeleteTaskDialog({
  task,
  busy,
  onConfirm,
  onClose,
}: {
  task: ApiTask;
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const series = Boolean(task.seriesId || task.recurrenceRule);
  const dialogRef = useDialogFocus<HTMLDivElement>(onClose);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/35 p-4">
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="w-full max-w-sm rounded-sm bg-white p-5 text-[#323130] shadow-xl dark:bg-[#292929] dark:text-[#f3f2f1]"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-task-title"
      >
        <h2 id="delete-task-title" className="text-lg font-semibold">
          Delete {series ? "recurring series" : "task"} “{task.title}”?
        </h2>
        <p className="mt-2 text-sm text-[#797775] dark:text-[#c8c6c4]">
          {series
            ? "This permanently deletes every occurrence in the series and its steps."
            : "This permanently deletes the task and its steps."}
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
            {series ? "Delete series" : "Delete task"}
          </button>
        </div>
      </div>
    </div>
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
  readOnly: boolean;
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
  readOnly,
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
      draggable={!readOnly}
      onDragStart={(event) => {
        if (readOnly) {
          event.preventDefault();
          return;
        }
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
          <span
            className="flex flex-none items-center text-[#797775] dark:text-[#a19f9d]"
            title="Shared list"
            aria-label="Shared list"
          >
            <Users className="size-4" aria-hidden="true" />
          </span>
        )}
      </button>

      {!readOnly && (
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
      )}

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
  const dialogRef = useDialogFocus<HTMLDivElement>(onClose);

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
        ref={dialogRef}
        tabIndex={-1}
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
  const dialogRef = useDialogFocus<HTMLDivElement>(onClose);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4">
      <div
        ref={dialogRef}
        tabIndex={-1}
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
