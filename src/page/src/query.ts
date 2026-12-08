import { QueryClient } from "@tanstack/react-query";
import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import { del, get, set } from "idb-keyval";

export const QUERY_CACHE_KEY = "todo-query-cache";
export const PERSIST_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
export const LAST_SYNCED_PREFIX = "todo-last-synced:";

const storage = {
  getItem: async (key: string) => ((await get(key)) as string | undefined) ?? null,
  setItem: async (key: string, value: string) => {
    await set(key, value);
  },
  removeItem: async (key: string) => {
    await del(key);
  },
};

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: PERSIST_MAX_AGE,
      retry: 0,
      refetchOnWindowFocus: false,
    },
  },
});

export const persister = createAsyncStoragePersister({
  storage,
  key: QUERY_CACHE_KEY,
  throttleTime: 1_000,
});

export function cacheKeys(accountKey: string) {
  return {
    me: ["me", accountKey] as const,
    lists: ["lists", accountKey] as const,
    tasks: (listId: string) => ["tasks", accountKey, listId] as const,
    view: (view: string) => ["view", accountKey, view] as const,
  };
}

export function purgeListCache(accountKey: string, listId: string) {
  queryClient.removeQueries({ queryKey: ["tasks", accountKey, listId] });
}

export function readLastSynced(accountKey: string): string | null {
  return localStorage.getItem(`${LAST_SYNCED_PREFIX}${accountKey}`);
}

export function writeLastSynced(accountKey: string, value = new Date().toISOString()) {
  localStorage.setItem(`${LAST_SYNCED_PREFIX}${accountKey}`, value);
}

export async function clearPersistedCache() {
  queryClient.clear();
  await del(QUERY_CACHE_KEY);

  for (let index = localStorage.length - 1; index >= 0; index -= 1) {
    const key = localStorage.key(index);
    if (key?.startsWith(LAST_SYNCED_PREFIX)) {
      localStorage.removeItem(key);
    }
  }
}
