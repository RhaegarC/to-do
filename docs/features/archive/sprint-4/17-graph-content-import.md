# Feature 17 — Graph content import

**Status:** Archived (complete)

**Priority:** 17

**Depends on:** 16

**PRD:** FR-IM-05–FR-IM-08, FR-IM-11–FR-IM-13, FR-IM-15, Appendix A

**Design:** None; the wizard UI is feature 18. The summary data produced here feeds it.

## Summary

Map Microsoft To Do content into ToDo: lists, tasks, steps, linked resources, and raw recurrence.
Apply the owned-list default and shared-list opt-in, merge-new semantics, content-free tombstones,
partial-failure handling, and an accurate summary. No write-back to Microsoft.

## Scope

- Enumerate `/me/todo/lists` in Graph v1.0 with `$select` for `id`, `displayName`, `isOwner`,
  `isShared`, and `wellknownListName`.
- Import owned lists by default; import shared-with-you lists only when the job's `includeShared` is
  true, as independent personal copies with a warning; never reconstruct membership.
- Page tasks with checklist items, map title, notes, due/start, importance, completion timestamps,
  created/modified timestamps, and linked resources.
- Store raw recurrence JSON plus the import status; normalization is feature 14/18 territory, but
  the raw value must survive.
- Merge-new only: skip when `graph_import_map` has the source ID; skip when a tombstone exists;
  never update an existing local item.
- Write a content-free tombstone when a locally deleted imported item must stay deleted; remove map
  rows and write tombstones as PRD §9.2 describes.
- Record counts and per-item errors in the summary; a single list/task failure does not abort the
  job. Surface `MailboxNotEnabledForRESTAPI` and similar provider errors actionably.
- Add unit mapping tests against recorded Graph fixtures, database tests for map/tombstone/cascade,
  and host tests for job ownership and idempotent repeat import.

## Acceptance criteria

- [ ] Owned lists import by default; shared-with-you lists import only with the opt-in and are
  marked as copies.
- [ ] A task imports with its steps, notes, dates, importance, completion, linked resources, and raw
  recurrence.
- [ ] Re-import adds new items only; an existing mapped item is skipped; a tombstoned item is not
  resurrected.
- [ ] A deleted imported list/task creates a content-free tombstone and removes map rows per PRD.
- [ ] A single item failure is recorded and does not abort the job; the summary counts every skip
  with a reason.
- [ ] No Graph write call is made.
- [ ] Unit, model, database, and host tiers pass; live Graph import is verified against a work and a
  personal account and recorded.
- [ ] The summary data is sufficient for the feature 18 wizard.

## Tests (TDD) and verification

- **Unit tier:** Graph fixture → local field mapping, ownership filter, merge/tombstone decision,
  summary counting, error classification.
- **Model/Database tier:** import map keys, tombstone PK, cascade with user/list/task, repeat-import
  skip, no duplicate rows.
- **Host tier:** job ownership, repeat import idempotence, summary contents.
- **External service:** recorded Graph fixtures for mapping; live verification-only against dev
  accounts. State the seam: no automated test drives HTTP → Graph → D1.
- **Frontend:** none; feature 18 consumes the summary.

## Non-goals

- Attachments (feature 18).
- Manual task order, My Day history, list groups, themes, or membership reconstruction.
- Updating changed source items on re-import.
- Writing to Microsoft To Do.
