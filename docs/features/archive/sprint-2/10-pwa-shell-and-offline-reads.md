# Feature 10 — PWA shell and offline reads

**Status:** Archived (complete)

**Priority:** 10

**Depends on:** 06, 07, 08

**PRD:** FR-OF-01–FR-OF-03, FR-OF-07 (partial), FR-OF-09, §14.4

**Design:** [`/Figma`](../../../../Figma); see the [design parity contract](../../00-design-parity.md). The offline
banner, last-synced indicator, install prompt, and update prompt are UI-bearing.

## Summary

Make the app installable and useful without connectivity for reading. The service worker caches the
app shell and static assets; TanStack Query persists list/task snapshots to IndexedDB; the UI shows
offline and last-synced state. Writes remain online-only until Sprint 4.

## Scope

- Add a web manifest: name, short name, icons 192/512/maskable, theme/background, standalone display,
  start URL, and shortcuts for My Day and New task.
- Add a service worker via `vite-plugin-pwa`: precache the app shell and static assets, provide a
  navigation fallback, and do **not** cache API responses.
- Persist TanStack Query data to IndexedDB under a per-user key; restore accessible list snapshots
  offline; enforce a bounded cache lifetime.
- Show an offline indicator, last-synced time, and a read-only offline banner on shared lists.
- Show an install prompt where the browser supports it; document iOS Add-to-Home-Screen behavior.
- Prompt reload when a new service worker is ready; never discard unsynced state (none yet).
- Keep the app shell English-only and within the PRD performance budget.

## Acceptance criteria

- [ ] The app installs from Chromium and can be added to the Home Screen on iOS Safari; manifest
  fields and icons are valid.
- [ ] Previously opened lists/tasks are readable offline from IndexedDB; the UI shows last-synced
  and offline state.
- [ ] The service worker does not cache API responses; no task data is served from the shell cache.
- [ ] Shared lists (when they exist) show a read-only offline banner; no offline write affordance is
  offered in this sprint.
- [ ] A new service worker prompts reload without losing data.
- [ ] Manual verification covers install, offline reload, and recovery.
- [ ] The shell, offline banner, and install/update prompts match the in-scope `/Figma` design and
  the design-parity checklist.
- [ ] No frontend test-first claim is made; frontend is manual per the standard.

## Tests (TDD) and verification

This feature is **frontend-manual** per the global standard. There is no fake test for installability
or service-worker behavior. Add unit tests only for pure cache-key/version helpers if they exist.

```text
# Manual:
# 1. Build the Pages app and load it in Chromium; install it.
# 2. Open a list, go offline, reload: the shell and cached list render with an offline banner.
# 3. Reconnect: data refreshes; last-synced updates.
# 4. Deploy a new service worker: the update prompt appears.
# 5. Repeat install/reload on iOS Safari (Add to Home Screen).
```

## Non-goals

- Offline writes, queued mutations, conflict review, or cache purge on 403/404 (Sprint 4).
- Push notifications or background sync (Sprint 4 for sync fallback; no push in v1).
- Caching API responses in the service worker.
- Native app wrappers.
