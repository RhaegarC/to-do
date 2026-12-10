# Feature 14 — Recurrence engine

**Status:** Archived (complete)

**Priority:** 14

**Depends on:** 07

**PRD:** FR-RC-01–FR-RC-08, FR-LT-07

**Design:** [`/Figma`](../../../../Figma); see the [design parity contract](../../00-design-parity.md). The repeat
editor, series confirmation, and recurrence summary in the task detail are UI-bearing.

## Summary

Make tasks repeat correctly. A recurring task stores a normalized RRULE, raw source recurrence when
imported, an IANA timezone, a `series_id`, and the occurrence due timestamp. Completing an
occurrence creates exactly one successor; deleting any occurrence deletes the whole series. DST and
timezone behavior is defined and tested.

## Scope

- Add recurrence fields to task create/update: daily, weekly with selected weekdays, monthly
  day-of-month, yearly month/day, interval, and end condition (never/date/count). Require a due date.
- Store `recurrence_rule` (RRULE), `recurrence_raw` (when imported), `recurrence_time_zone`,
  `series_id`, and `occurrence_due_at`.
- On completion, create one successor after the current due date in the task timezone; unique
  `(series_id, occurrence_due_at)` makes concurrent completion idempotent. Copy title/notes/
  importance/recurrence and steps reset to incomplete; do not copy attachments.
- Delete series: deleting any occurrence removes all rows with the same `series_id`, including
  completed occurrences and attachments, after a confirmation naming the series.
- Edit title/notes/importance/recurrence affects the current occurrence and future spawns; completed
  occurrences are unchanged.
- Handle DST: nonexistent local time shifts forward; ambiguous time uses the earlier offset.
- Build the repeat editor, series delete confirmation, and recurrence display in the task detail.

## Acceptance criteria

- [ ] Daily/weekly/monthly/yearly rules with interval and end conditions round-trip and generate the
  expected next due date.
- [ ] A task without a due date cannot be made recurring.
- [ ] Completing an occurrence creates exactly one successor; two simultaneous completes create one;
  the completed occurrence remains.
- [ ] Steps are copied and reset; attachments are not copied.
- [ ] Deleting any occurrence deletes the entire series and its attachments after confirmation.
- [ ] Spring-forward and fall-back cases produce the documented next occurrence.
- [ ] Editing the series changes future spawns but not completed occurrences.
- [ ] Repeat UI matches the in-scope `/Figma` design and is verified manually.
- [ ] Unit, database, and host tiers pass.

## Tests (TDD) and verification

- **Unit tier:** RRULE construction/parsing, next-occurrence math across DST, end conditions, series
  edit semantics.
- **Database tier:** unique occurrence constraint under concurrent inserts, series delete transaction
  and attachment cascade, copied steps.
- **Host tier:** create/update recurrence, complete, reopen, series delete; 401/403/404.
- **Frontend:** manual repeat/delete-series flows against `/Figma`.

## Non-goals

- Relative monthly/yearly UI beyond what the PRD supports; import mapping may normalize them in
  feature 18.
- Copying attachments or linked resources to the next occurrence.
- Moving a recurring task between lists (PRD FR-LT-06).
- Reminders or notifications for occurrences.
