# Mission: Sprint 2 — Personal core

**Status:** Complete — features 06–10 archived; PWA install/offline manual verification pending.

**Sprint:** 2

**Design references:** [`/Figma`](../../Figma) is the visual source of truth; see the
[design parity contract](00-design-parity.md). This sprint implements the main application screens;
match the prototype's sidebar, task pane, detail pane, responsive behavior, light/dark themes, and
states. Assignee and reminder controls are hidden per the contract.

## Mission

Deliver the personal task-management core: lists, tasks, steps, ordering, search, My Day/Planned/
Important/Tasks/Completed, and an installable PWA whose accessible lists are readable offline. At
the end of this sprint a single user can run their day end to end without sharing, importing, or
editing offline.

## Subtask sequence

| Subtask | Scope | Depends on | Status |
|---|---|---|---|
| [06 — Lists and ordering](archive/sprint-2/06-lists-and-ordering.md) | List CRUD, owner membership, fractional ordering, default list, list navigation UI. | Sprint 1 | Archived |
| [07 — Tasks and steps](archive/sprint-2/07-tasks-and-steps.md) | Task CRUD, completion, importance, dates, notes, steps, reorder, move, hard delete. | 06 | Archived |
| [08 — Smart views and My Day](archive/sprint-2/08-smart-views-and-my-day.md) | Private My Day, Planned, Important, Tasks, Completed views with timezone-aware grouping. | 07 | Archived |
| [09 — Search](archive/sprint-2/09-search.md) | Access-scoped title/notes search with escaped wildcards and pagination. | 07 | Archived |
| [10 — PWA shell and offline reads](archive/sprint-2/10-pwa-shell-and-offline-reads.md) | Manifest, service worker, app shell cache, IndexedDB query persistence, offline indicator. | 06–08 | Archived |

## Out of scope

- Sharing, invitations, roles, polling, recurrence, and attachments (Sprint 3).
- Graph import, offline writes, and conflict review (Sprint 4).
- Export, account deletion, abuse guardrails, accessibility/performance, and launch hardening
  (Sprint 5).

## Sequencing caveat

**The PWA is read-only offline until Sprint 4 lands.** Do not advertise offline editing, queued
writes, or conflict handling in this sprint. The UI must make the read-only offline state explicit.

## Definition of Done

- [ ] Features 06–10 meet their acceptance criteria and are archived after merge.
- [ ] A user can create, rename, reorder, and delete lists; create, edit, complete, reorder, move,
  and delete tasks and steps; and see My Day, Planned, Important, Tasks, and Completed.
- [ ] Search is access-scoped, escapes `%`/`_`, paginates, and never returns a task from a list the
  caller cannot access.
- [ ] The app installs as a PWA, serves the English UI shell, and reads previously opened lists
  offline from IndexedDB.
- [ ] Frontend flows match the in-scope `/Figma` design and the [design parity checklist](00-design-parity.md),
  verified manually on desktop and a mobile viewport.
- [ ] Unit, model, database, and host tiers pass; the database tier ran, not skipped.
- [ ] No review comments remain open and every feature PR is merged to `develop`.
- [ ] The PRD is updated if a schema or API convention changed.
