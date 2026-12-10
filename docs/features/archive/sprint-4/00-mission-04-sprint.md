# Mission: Sprint 4 — Migration and offline continuity

**Status:** Archived — features 16–20 complete; live Graph and manual offline verification pending.

**Sprint:** 4

**Design references:** [`/Figma`](../../../../Figma) is the visual source of truth; see the
[design parity contract](../../00-design-parity.md). The prototype does not show import or offline
states; extend its detail-card, action-card, banner, and status patterns rather than inventing a new
visual system.

## Mission

Make data move safely in both directions of the network boundary. At the end of this sprint a
signed-in user can import their Microsoft To Do lists, tasks, steps, links, recurrence, and
attachments through Graph with resumable progress and a clear summary; and a user can keep editing an
unshared list offline, replay idempotently on reconnect, and review a server-wins conflict without
losing the local draft.

## Subtask sequence

| Subtask | Scope | Depends on | Status |
|---|---|---|---|
| [16 — Import job orchestration](16-import-job-orchestration.md) | `import_jobs`, one running job/user, tick contract, cursor/phase/counts, 429 and token-expiry handling, cancel. | 04, 06, 07, 11 | Archived |
| [17 — Graph content import](17-graph-content-import.md) | Graph v1.0 lists/tasks/steps/links/recurrence mapping, `isOwner`/`isShared` filter, merge-new, tombstones, summary, partial failures. | 16 | Archived |
| [18 — Graph attachments, recurrence, and wizard](18-graph-attachments-recurrence-and-wizard.md) | Attachment `$value` streaming to R2, oversize records, recurrence import status, shared-list opt-in, wizard/summary UI. | 14, 15, 17 | Archived |
| [19 — Offline mutation queue](19-offline-mutation-queue.md) | Queue for unshared lists, client UUIDv7 IDs, idempotent replay, membership-change block, background-sync fallback. | 07, 10, 11 | Archived |
| [20 — Conflict review and cache purge](20-conflict-review-and-cache-purge.md) | Server-wins 409 review draft, re-apply/discard, sign-out purge, 403/404 list purge, update prompt. | 19 | Archived |

## Out of scope

- Writing anything back to Microsoft To Do.
- Reconstructing shared-list membership, list groups, themes, manual order, or My Day history.
- Offline writes on shared lists; shared-list writes require connectivity.
- Field-level automatic merge; the PRD selects server-wins with a review draft.
- Background/continuous mirroring, push notifications, or real-time collaboration.
- Export, account deletion, abuse guardrails, and launch hardening (Sprint 5).

## Sequencing caveat

**Import is a time-limited capability.** The Microsoft To Do API retires on an unannounced date after
the apps retire on 30 June 2027; do not market import as permanent. **Offline writes are allowed only
on lists that were unshared at enqueue time**; if a list becomes shared or access is lost, replay is
blocked and surfaced, never executed. **The Graph token is request-scoped** and must never be stored
or logged.

## Definition of Done

- [ ] Features 16–20 meet their acceptance criteria and are archived after merge.
- [ ] A user can start one import job, close the tab, reopen, and resume from the cursor without
  duplicates.
- [ ] Graph `429`/`503` pauses the job and honors `Retry-After`; an expired Graph token returns
  `token_expired` and resumes after the SPA acquires a fresh token.
- [ ] The Graph token is never stored in D1/R2 or written to logs.
- [ ] Owned lists import by default; shared-with-you lists import only with the opt-in and carry an
  explicit warning.
- [ ] Re-import adds new items only; a deleted imported item stays deleted via a content-free
  tombstone; reset history is explicit and warns about duplication.
- [ ] Attachments ≤25 MiB stream into R2; larger ones create `skipped_too_large` records; every skip
  has a reason in the summary.
- [ ] Airplane-mode create/edit/reorder/complete on an unshared list queues and replays correctly.
- [ ] A version conflict stops the mutation, shows the server row beside the local draft, and never
  applies the local draft automatically.
- [ ] A list that became shared, or that the user lost access to, blocks replay and surfaces why.
- [ ] Live import verification is recorded for a work account and a personal account, including a
  resume and a 429.
- [ ] Frontend wizard/offline/conflict flows match the in-scope `/Figma` design and the
  [design parity checklist](../../00-design-parity.md), verified manually.
- [ ] Unit, model, database, and host tiers pass; the database tier ran, not skipped.
- [ ] No review comments remain open and every feature PR is merged to `develop`.
