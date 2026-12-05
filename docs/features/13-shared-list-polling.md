# Feature 13 — Shared-list polling

**Status:** Planned

**Priority:** 13

**Depends on:** 07, 11

**PRD:** §10.4, decision 6, FR-SH-01, FR-SH-06

**Design:** [`/Figma`](../../Figma); see the [design parity contract](00-design-parity.md). The
shared-list banner, freshness indicator, and stale/error states are UI-bearing.

## Summary

Keep an open shared list reasonably fresh without WebSockets or Durable Objects: return an ETag for
a list snapshot, poll only while the tab is visible, refetch on focus and local mutation, and treat
304 as unchanged. Add the role-aware banner so members know why they can or cannot edit.

## Scope

- Add an ETag to `GET /lists/:id/tasks`, computed from `lists.updated_at`, `MAX(tasks.updated_at)`,
  the task count, and a user-scoped My Day timestamp where applicable.
- Return 304 for `If-None-Match` matches; ensure step, attachment, recurrence-successor, and My Day
  changes bump a timestamp included in the ETag.
- Client polling: every 10–15 seconds only while `document.visibilityState === 'visible'`; stop after
  5 minutes of no interaction; exponential backoff on errors; refetch on window focus and after a
  successful local mutation.
- Reconcile optimistic local updates with the server response or 409.
- Add the shared-list banner: role, editing availability, and read-only explanation for viewers.
- Do not add WebSockets, Durable Objects, presence, or a deletion feed.

## Acceptance criteria

- [ ] An unchanged list returns 304 and the client does not re-render the task list.
- [ ] Another member's create/edit/complete/delete appears within the polling interval when the tab
  is visible, without a manual refresh.
- [ ] A hidden tab does not poll; returning to it refetches.
- [ ] Step/attachment/recurrence-successor/My Day changes affect the ETag.
- [ ] A viewer sees the read-only banner and cannot write; an editor/owner sees the correct role.
- [ ] Polling backs off on errors and stops when idle.
- [ ] Frontend behavior matches the in-scope `/Figma` design and is verified manually with two accounts.

## Tests (TDD) and verification

- **Unit tier:** ETag composition and change detection; polling schedule/backoff policy.
- **Host tier:** ETag/304 for unchanged and changed snapshots; ETag changes after a task, step,
  attachment, and My Day mutation; role-aware snapshot.
- **Frontend:** manual two-browser verification against `/Figma`.

## Non-goals

- Real-time push, presence, or collaborative cursors.
- A deletion/tombstone feed for normal polling; the ETag changes on count/updated_at.
- Polling in background tabs or offline.
- Offline writes (Sprint 4).
