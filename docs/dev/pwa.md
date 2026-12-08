# PWA install and offline behavior

## Install

- **Chromium-based browsers:** open ToDo over HTTPS (or `http://localhost:5173` in development) and use
  the **Install app** button in the sidebar, or the browser's Install action. The app opens in
  standalone mode from `start_url: "/"`.
- **iOS Safari:** open ToDo, tap **Share**, then **Add to Home Screen**. iOS does not expose the
  `beforeinstallprompt` install button; this manual step is required.

The manifest supplies 192 px and 512 px icons plus a maskable 512 px icon, the ToDo theme/background
colors, and shortcuts for **My Day** (`/?view=my-day`) and **New task** (`/?newTask=1`).

## Offline reads

- The service worker precaches only the app shell and static assets. It has no runtime route that
  caches API responses, and `/api/` navigations are excluded from the fallback.
- Lists, tasks, and smart-view snapshots are written to TanStack Query's IndexedDB cache under
  per-user query keys. The cache is bounded to 7 days.
- The app shows an **Offline** banner with the last-synced time. Previously opened list and task
  snapshots remain readable. Writes, list actions, My Day changes, and search are disabled until
  reconnecting.
- Shared lists show a read-only banner while offline.
- Signing out clears the persisted query cache and last-synced markers.

## Update and verification

When a new service worker is waiting, ToDo shows a **Reload** banner. Reloading activates the new
worker; there is no queued offline write state to preserve in this sprint.

Manual verification:

1. Build the Pages app and load it in Chromium; install it.
2. Open a list, go offline, reload: the shell and cached list render with the offline banner.
3. Reconnect: data refreshes and the last-synced time updates.
4. Build/deploy a new service worker: the reload prompt appears.
5. Repeat install/reload on iOS Safari using Add to Home Screen.
