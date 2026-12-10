/* Background Sync replay for the ToDo offline queue.
 *
 * The page stores a short-lived API token and the queue in IndexedDB. This
 * script is imported into the generated Workbox service worker and is only
 * used where the browser supports Background Sync; foreground drain remains
 * the fallback on iOS and other browsers without it.
 */
(function () {
  "use strict";

const DB_NAME = "keyval-store";
const STORE_NAME = "keyval";
const AUTH_KEY = "todo-offline-auth";
const LOCK_PREFIX = "todo-offline-drain-lock:";

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME);

    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readValue(key) {
  const database = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readonly");
    const request = transaction.objectStore(STORE_NAME).get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    transaction.oncomplete = () => database.close();
  });
}

async function writeValue(key, value) {
  const database = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put(value, key);
    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = () => reject(transaction.error);
  });
}

function queueKey(accountKey, listId) {
  return `todo-offline-queue:${accountKey}:${listId}`;
}

function indexKey(accountKey) {
  return `todo-offline-queue-index:${accountKey}`;
}

function isCreate(kind) {
  return kind.startsWith("create-");
}

function isDelete(kind) {
  return kind.startsWith("delete-");
}

function decision(kind, status) {
  if (status >= 200 && status < 300) return "applied";
  if (isCreate(kind) && status === 409) return "applied";
  if (isDelete(kind) && status === 404) return "applied";
  if (status === 401 || status === 408 || status === 429 || status >= 500) {
    return "retry";
  }

  return "blocked";
}

async function execute(baseUrl, token, mutation) {
  let method = "POST";
  let path = "/api/v1/lists";
  let body;

  switch (mutation.kind) {
    case "create-list":
      body = {
        id: mutation.list.id,
        name: mutation.list.name,
        sortKey: mutation.list.sortKey,
        isDefault: mutation.list.isDefault,
      };
      break;
    case "create-task":
      path = `/api/v1/lists/${encodeURIComponent(mutation.listId)}/tasks`;
      body = mutation.task;
      break;
    case "update-task":
      method = "PATCH";
      path = `/api/v1/tasks/${encodeURIComponent(mutation.taskId)}`;
      body = { expectedVersion: mutation.expectedVersion, ...mutation.changes };
      break;
    case "reorder-task":
      path = `/api/v1/tasks/${encodeURIComponent(mutation.taskId)}/reorder`;
      body = { expectedVersion: mutation.expectedVersion, sortKey: mutation.sortKey };
      break;
    case "complete-task":
      path = `/api/v1/tasks/${encodeURIComponent(mutation.taskId)}/complete`;
      body = { expectedVersion: mutation.expectedVersion, completed: mutation.completed };
      break;
    case "delete-task":
      method = "DELETE";
      path = `/api/v1/tasks/${encodeURIComponent(mutation.taskId)}`;
      break;
    case "create-step":
      path = `/api/v1/tasks/${encodeURIComponent(mutation.taskId)}/steps`;
      body = mutation.step;
      break;
    case "update-step":
      method = "PATCH";
      path = `/api/v1/steps/${encodeURIComponent(mutation.stepId)}`;
      body = { expectedVersion: mutation.expectedVersion, ...mutation.changes };
      break;
    case "delete-step":
      method = "DELETE";
      path = `/api/v1/steps/${encodeURIComponent(mutation.stepId)}`;
      break;
    default:
      return "blocked";
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  return decision(mutation.kind, response.status);
}

async function replayQueue(baseUrl, token, accountKey, listId) {
  let queue = (await readValue(queueKey(accountKey, listId))) || [];
  let applied = 0;

  while (queue.length) {
    const result = await execute(baseUrl, token, queue[0]);

    if (result === "retry" || result === "blocked") {
      await writeValue(queueKey(accountKey, listId), queue);
      return applied;
    }

    queue = queue.slice(1);
    applied += 1;
    await writeValue(queueKey(accountKey, listId), queue);
  }

  return applied;
}

async function acquireLock(accountKey) {
  const key = `${LOCK_PREFIX}${accountKey}`;
  const now = Date.now();
  const current = await readValue(key);

  if (current && current.owner !== "service-worker" && current.expiresAt > now) {
    return false;
  }

  await writeValue(key, { owner: "service-worker", expiresAt: now + 2 * 60_000 });
  return true;
}

async function releaseLock(accountKey) {
  await writeValue(`${LOCK_PREFIX}${accountKey}`, null);
}

async function drain() {
  const auth = await readValue(AUTH_KEY);

  if (!auth || !auth.token || !auth.apiBaseUrl || auth.expiresAt <= Date.now()) {
    return;
  }

  if (!(await acquireLock(auth.accountKey))) {
    return;
  }

  try {
    await drainLocked(auth);
  } finally {
    await releaseLock(auth.accountKey);
  }
}

async function drainLocked(auth) {
  const index = (await readValue(indexKey(auth.accountKey))) || [];

  if (!index.length) {
    return;
  }

  let lists;

  try {
    const response = await fetch(`${auth.apiBaseUrl}/api/v1/lists`, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });

    if (!response.ok) {
      return;
    }

    lists = (await response.json()).lists || [];
  } catch {
    return;
  }

  let applied = 0;
  const remaining = [];

  for (const listId of index) {
    const queue = (await readValue(queueKey(auth.accountKey, listId))) || [];

    if (!queue.length) {
      continue;
    }

    const list = lists.find((entry) => entry.id === listId);

    if (!list && queue[0].kind !== "create-list") {
      remaining.push(listId);
      continue;
    }

    if (list && (list.memberCount !== 1 || list.role !== "owner")) {
      remaining.push(listId);
      continue;
    }

    applied += await replayQueue(auth.apiBaseUrl, auth.token, auth.accountKey, listId);
    const left = (await readValue(queueKey(auth.accountKey, listId))) || [];

    if (left.length) {
      remaining.push(listId);
    }
  }

  await writeValue(indexKey(auth.accountKey), remaining);

  if (!remaining.length) {
    await writeValue(AUTH_KEY, null);
  }

  if (applied > 0) {
    const clientList = await self.clients.matchAll({
      type: "window",
      includeUncontrolled: true,
    });

    for (const client of clientList) {
      client.postMessage({ type: "todo-offline-synced" });
    }
  }
}

self.addEventListener("sync", (event) => {
  if (event.tag === "todo-offline-drain") {
    event.waitUntil(drain());
  }
});
})();
