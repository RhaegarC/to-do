import { get, set } from "idb-keyval";
import {
  dequeueMutation,
  enqueueMutation,
  queueIndexKey,
  queueStorageKey,
  replayDecision,
  replayBlockMessage,
  type OfflineMutation,
} from "../../shared/offline";

const OFFLINE_AUTH_KEY = "todo-offline-auth";
const OFFLINE_LOCK_PREFIX = "todo-offline-drain-lock:";

export type ReplayResult =
  | { status: "idle" | "done"; applied: number }
  | { status: "retry"; applied: number; message: string }
  | {
      status: "blocked";
      applied: number;
      message: string;
      reason: "missing" | "shared" | "conflict" | "forbidden";
      mutation?: OfflineMutation;
    };

function tokenExpiry(token: string): number {
  try {
    const payload = JSON.parse(
      atob(token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/")),
    ) as { exp?: number };

    return typeof payload.exp === "number"
      ? payload.exp * 1000
      : Date.now() + 50 * 60_000;
  } catch {
    return Date.now() + 50 * 60_000;
  }
}

export async function saveOfflineAuth(
  accountKey: string,
  token: string,
  baseUrl: string,
): Promise<void> {
  if (!baseUrl) {
    return;
  }

  await set(OFFLINE_AUTH_KEY, {
    accountKey,
    token,
    apiBaseUrl: baseUrl,
    expiresAt: tokenExpiry(token),
  });
}

export async function clearOfflineAuth(): Promise<void> {
  await set(OFFLINE_AUTH_KEY, null);
}

export async function acquireOfflineDrainLock(
  accountKey: string,
  owner: string,
): Promise<boolean> {
  const key = `${OFFLINE_LOCK_PREFIX}${accountKey}`;
  const now = Date.now();
  const current = (await get(key)) as { owner: string; expiresAt: number } | undefined;

  if (current && current.owner !== owner && current.expiresAt > now) {
    return false;
  }

  await set(key, { owner, expiresAt: now + 2 * 60_000 });
  return true;
}

export async function releaseOfflineDrainLock(
  accountKey: string,
  owner: string,
): Promise<void> {
  const key = `${OFFLINE_LOCK_PREFIX}${accountKey}`;
  const current = (await get(key)) as { owner: string } | undefined;

  if (!current || current.owner === owner) {
    await set(key, null);
  }
}

export async function requestBackgroundSync(): Promise<void> {
  try {
    const registration = await navigator.serviceWorker?.ready;
    const sync = (registration as ServiceWorkerRegistration & {
      sync?: { register(tag: string): Promise<void> };
    })?.sync;

    await sync?.register("todo-offline-drain");
  } catch {
    // Foreground drain remains the fallback where Background Sync is absent.
  }
}

async function readIndex(accountKey: string): Promise<string[]> {
  return ((await get(queueIndexKey(accountKey))) as string[] | undefined) ?? [];
}

async function writeIndex(accountKey: string, listIds: string[]): Promise<void> {
  await set(queueIndexKey(accountKey), [...new Set(listIds)]);
}

export async function readOfflineQueue(
  accountKey: string,
  listId: string,
): Promise<OfflineMutation[]> {
  return ((await get(queueStorageKey(accountKey, listId))) as OfflineMutation[] | undefined) ?? [];
}

export async function queuedListIds(accountKey: string): Promise<string[]> {
  const ids = await readIndex(accountKey);
  const active: string[] = [];

  for (const listId of ids) {
    if ((await readOfflineQueue(accountKey, listId)).length) {
      active.push(listId);
    }
  }

  if (active.length !== ids.length) {
    await writeIndex(accountKey, active);
  }

  return active;
}

export async function offlineQueueCount(
  accountKey: string,
  listId: string,
): Promise<number> {
  return (await readOfflineQueue(accountKey, listId)).length;
}

export async function appendOfflineMutation(
  accountKey: string,
  mutation: OfflineMutation,
): Promise<void> {
  const queue = await readOfflineQueue(accountKey, mutation.listId);
  await set(
    queueStorageKey(accountKey, mutation.listId),
    enqueueMutation(queue, mutation),
  );
  await writeIndex(accountKey, [...(await readIndex(accountKey)), mutation.listId]);
}

export async function replaceOfflineQueue(
  accountKey: string,
  listId: string,
  queue: OfflineMutation[],
): Promise<void> {
  await saveQueue(accountKey, listId, queue);

  if (queue.length) {
    await writeIndex(accountKey, [...(await readIndex(accountKey)), listId]);
  }
}

async function saveQueue(
  accountKey: string,
  listId: string,
  queue: OfflineMutation[],
): Promise<void> {
  if (queue.length === 0) {
    await set(queueStorageKey(accountKey, listId), []);
    const index = await readIndex(accountKey);
    await writeIndex(
      accountKey,
      index.filter((entry) => entry !== listId),
    );
    return;
  }

  await set(queueStorageKey(accountKey, listId), queue);
}

export async function replayOfflineQueue(
  accountKey: string,
  listId: string,
  execute: (mutation: OfflineMutation) => Promise<void>,
): Promise<ReplayResult> {
  let queue = await readOfflineQueue(accountKey, listId);

  if (!queue.length) {
    await saveQueue(accountKey, listId, []);
    return { status: "idle", applied: 0 };
  }

  let applied = 0;

  while (queue.length) {
    const mutation = queue[0]!;

    try {
      await execute(mutation);
    } catch (error) {
      const status =
        error &&
        typeof error === "object" &&
        "status" in error &&
        typeof (error as { status: unknown }).status === "number"
          ? (error as { status: number }).status
          : 0;
      const decision = replayDecision(mutation.kind, status);

      if (decision === "applied") {
        queue = dequeueMutation(queue);
        await saveQueue(accountKey, listId, queue);
        applied += 1;
        continue;
      }

      await saveQueue(accountKey, listId, queue);

      if (decision === "retry") {
        return {
          status: "retry",
          applied,
          message: "Saved changes are waiting for a connection.",
        };
      }

      const reason =
        decision === "conflict" ? "conflict" : status === 404 ? "missing" : "forbidden";

      return {
        status: "blocked",
        applied,
        message: replayBlockMessage(reason),
        reason,
        mutation,
      };
    }

    queue = dequeueMutation(queue);
    await saveQueue(accountKey, listId, queue);
    applied += 1;
  }

  return { status: "done", applied };
}

export async function purgeOfflineList(
  accountKey: string,
  listId: string,
): Promise<void> {
  await set(queueStorageKey(accountKey, listId), []);
  const index = await readIndex(accountKey);
  await writeIndex(
    accountKey,
    index.filter((entry) => entry !== listId),
  );

  if (!(await readIndex(accountKey)).length) {
    await clearOfflineAuth();
  }
}

export async function clearOfflineQueues(accountKey: string): Promise<void> {
  const listIds = await readIndex(accountKey);

  for (const listId of listIds) {
    await set(queueStorageKey(accountKey, listId), []);
  }

  await set(queueIndexKey(accountKey), []);
  await clearOfflineAuth();
}
