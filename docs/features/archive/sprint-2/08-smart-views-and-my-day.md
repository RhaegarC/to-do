# Feature 08 — Smart views and My Day

**Status:** Archived (complete)

**Priority:** 8

**Depends on:** 07

**PRD:** FR-SV-01–FR-SV-05

**Design:** [`/Figma`](../../../../Figma); see the [design parity contract](../../00-design-parity.md). The smart
view navigation, grouped task lists, and My Day affordances are UI-bearing.

## Summary

Deliver the planning surfaces that make the list model usable day to day: a private per-user My Day,
Planned (due dates incl. overdue), Important (high importance), Tasks (all open), and Completed.
Every view is membership-scoped and respects the user's timezone.

## Scope

- Add `POST /tasks/:id/my-day` and `DELETE /tasks/:id/my-day` for today's date in the user's
  timezone; add `GET /views/my-day`.
- Add `GET /views/planned`, `/views/important`, `/views/tasks`, and `/views/completed`.
- Enforce the My Day unique `(user_id, task_id, day)` key; purge rows older than 30 days in the
  maintenance job (the job itself can be a follow-up platform task; the schema and query are now).
- Group Planned by due date including overdue; Important by importance; Tasks by list; Completed by
  completion time descending.
- Exclude completed tasks from open views; include tasks completed today in My Day as designed.
- Build the view navigation, group headers, empty states, and My Day add/remove control.
- Keep My Day private even when shared lists arrive; the query is always keyed by the caller.

## Acceptance criteria

- [ ] My Day shows only the caller's rows for today; another user's My Day is never returned.
- [ ] Adding/removing My Day is idempotent for the same task/day; a past day does not carry over.
- [ ] Planned includes overdue and future due tasks; Important is high importance only; Tasks is all
  open tasks; Completed is newest first and cursor-paginated.
- [ ] All views are membership-scoped and respect the user's timezone; changing timezone changes
  which rows count as today.
- [ ] A viewer can read views and add/remove their own My Day but cannot write tasks.
- [ ] View UI matches the in-scope `/Figma` design and is verified manually on desktop and mobile.
- [ ] Unit, database, and host tiers pass.

## Tests (TDD) and verification

- **Unit tier:** date-boundary/My Day timezone rules, view filter definitions, grouping and ordering.
- **Database tier:** My Day uniqueness and cascade, 30-day purge query, completed/open predicates,
  index use for `(user_id, day)` and `(list_id, completed_at)`.
- **Host tier:** each view with two users and a shared list (use a fixture membership if Sprint 3 is
  not merged); assert no cross-user leakage; 401 anonymous.
- **Frontend:** manual view navigation, empty states, and My Day toggling against `/Figma`.

## Non-goals

- My Day suggestions or automatic carry-forward (not in PRD).
- Reminders or notifications.
- Search (feature 09).
- Shared-list polling (feature 13); views may be refetched normally until then.
