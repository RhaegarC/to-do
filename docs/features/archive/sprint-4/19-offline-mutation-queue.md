# Feature 19 — Offline mutation queue

**Status:** Archived (complete)

**Priority:** 19

**Depends on:** 07, 10, 11

**PRD:** FR-OF-04–FR-OF-06, FR-OF-08

**Design:** [`/Figma`](../../Figma); see the [design parity contract](00-design-parity.md). The offline
banner, queued-state indicator, and sync progress are UI-bearing.

## Summary

Let an unshared list accept writes while offline: queue mutations with client-generated UUIDv7 IDs
and expected versions, replay them in order on reconnect, and block replay if the list became shared
or the user lost access. Shared-list writes remain online-only.

## Scope

- Define "unshared list" as exactly one `list_members` row (the owner) at enqueue time; do not queue
  writes for any other list.
- Queue create/edit/reorder/complete/delete task and step mutations; client-generated IDs and
  expected versions; a per-user, per-list queue in IndexedDB.
- Replay in order on reconnect, online event, and app focus; use the Background Sync API where
  available, otherwise foreground drain.
- Block replay and surface the reason if membership changed or the user lost access; never execute
  against a list that is no longer unshared.
- Add a queued-state indicator and sync progress; allow a new list to be created offline (it is
  unshared by construction); do not support offline list rename/delete.
- Add unit tests for queue semantics/replay ordering and host tests for 409/403 membership changes.

## Acceptance criteria

- [ ] Creating, editing, reordering, completing, and deleting tasks/steps on an offline unshared list
  queues and replays correctly.
- [ ] A shared list offers no offline write affordance and cannot enter the queue.
- [ ] Replay is ordered and idempotent; a repeated replay does not duplicate a client-generated ID.
- [ ] If the list became shared or access was lost, replay is blocked and surfaced.
- [ ] Background Sync is used where available; a foreground drain works on iOS.
- [ ] Offline list creation works; offline list rename/delete is not offered.
- [ ] Unit and host tiers pass; frontend airplane-mode behavior is verified manually.
- [ ] The offline UI matches the in-scope `/Figma` design.

## Tests (TDD) and verification

- **Unit tier:** queue append/order, unshared eligibility, idempotent replay, membership-change
  decision, client-ID stability.
- **Database tier:** server-side 409/403 outcomes for replayed mutations; no duplicate rows.
- **Host tier:** replay with stale version, changed membership, and lost access.
- **Frontend:** manual airplane-mode queue/replay against `/Figma` on Chromium and iOS Safari.

## Non-goals

- Offline writes on shared lists.
- Field-level merge or automatic conflict resolution (feature 20, server-wins review).
- Offline attachment uploads.
- Push notifications or a background daemon outside the browser's sync capabilities.
