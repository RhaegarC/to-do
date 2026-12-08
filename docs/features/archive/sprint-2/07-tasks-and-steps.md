# Feature 07 — Tasks and steps

**Status:** Archived (complete)

**Priority:** 7

**Depends on:** 06

**PRD:** FR-LT-02–FR-LT-09, FR-SH-08, §10.2

**Design:** [`/Figma`](../../../../Figma); see the [design parity contract](../../00-design-parity.md). Task rows,
the inline add composer, and the task detail pane are UI-bearing.

## Summary

Implement the task and step model end to end for non-recurring tasks: create, edit, complete,
reorder, move between lists, and hard-delete, including notes, importance, due/start/reminder
timestamps, and ordered checklist steps. Recurrence behavior and attachments are deliberately
deferred to Sprint 3; the fields exist, the behavior does not.

## Scope

- Add task endpoints under `/lists/:id/tasks` and `/tasks/:id`: create with client UUIDv7, read,
  patch with `expectedVersion`, complete/reopen, reorder, move (non-recurring only), and delete.
- Validate title/notes lengths, importance enum, dates/timezones, and sort keys at the boundary.
- Completion is list-global: set `completed_at`/`completed_by`; reopening clears both.
- Add step endpoints: create, edit, complete, reorder, delete; enforce 200-step cap and 500-char
  titles.
- Render notes as plain text with preserved whitespace; no HTML/Markdown.
- Hard-delete the task and its steps/linked resources/My Day rows; attachments are a no-op until
  Sprint 3.
- Build the task list, inline add, detail pane, importance star, due date, step editor, move action,
  and delete confirmation.
- Do not expose recurrence editing or attachments yet; hide or disable those affordances until
  Sprint 3.

## Acceptance criteria

- [ ] A user can create, edit, complete/reopen, reorder, move, and delete a task; all fields
  round-trip.
- [ ] Title/notes/step limits are enforced at the boundary; a value one character over is rejected.
- [ ] A stale `expectedVersion` returns 409 with the current row; a successful update increments the
  version.
- [ ] Completion is shared/list-global; reopening clears `completed_at` and `completed_by`.
- [ ] A viewer cannot write; a non-member receives 404; IDOR tests cover task and step routes.
- [ ] A note containing `<script>` renders literally and creates no DOM node.
- [ ] A non-recurring task moves to another list where the caller is an editor on both; a recurring
  task returns 422 (feature 14 owns recurrence).
- [ ] Deleting a task cascades to steps and linked resources; no orphan rows.
- [ ] Task UI matches the in-scope `/Figma` design and is verified manually on desktop and mobile.

## Tests (TDD) and verification

- **Unit tier:** field validation at boundaries, importance enum, timezone parsing, sort-key
  validation, move eligibility, completion invariants.
- **Database tier:** task/step cascade, version increment, completion fields, 200-step cap,
  reorder ordering, move across lists.
- **Host tier:** CRUD, 401/403/404, 409 stale version, 422 boundary, IDOR for task and step.
- **Frontend:** manual create/edit/complete/reorder/step/move/delete flows against `/Figma`.

## Non-goals

- Recurrence engine, repeat UI, and series deletion (Sprint 3).
- Attachments and R2 (Sprint 3).
- My Day/Planned/Important/Completed views (feature 08).
- Sharing roles beyond the owner (Sprint 3); the completion rule is written now so it does not
  change when sharing lands.
- Rich text/Markdown, reminders delivery, or bulk actions.
