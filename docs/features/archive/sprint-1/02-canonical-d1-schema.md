# Feature 02 — Canonical D1 schema and migrations

**Status:** Archived (complete)

**Priority:** 2

**Depends on:** 01

**PRD:** §9.1–§9.4

**Design:** None; this feature has no UI.

## Summary

Implement the canonical v1 schema from PRD §9 as a Drizzle schema and a reviewed SQL migration:
users and settings, lists and members, invites, tasks, steps, linked resources, My Day, attachments,
import jobs/maps/tombstones, and export audit events. Establish the migration workflow that later
features extend.

## Scope

- Define every table, column, type, default, foreign key, cascade, check, unique, and partial unique
  index in PRD §9.1.
- Implement the index set in PRD §9.1 and §9.4, including `(list_id, sort_key)`,
  `(owner_user_id, sort_key)`, `(series_id, occurrence_due_at)` (partial), and one-owner-per-list.
- Configure Drizzle Kit to generate SQL into `/src/migrations`; wire Wrangler's
  `d1 migrations apply` to the same directory.
- Add a migration apply script for local and dev databases; keep production guarded for feature 05.
- Add model tests that assert schema shape and the generated SQL for critical constraints.
- Add database tests that apply migrations to a fresh local D1 and assert FK cascades, unique and
  partial unique constraints, defaults, and a row round-trip.
- Record the D1 limits that shape the schema (foreign keys always on, 2 MB text/BLOB, 100 bound
  parameters) in the schema comments or migration notes.

## Acceptance criteria

- [ ] All tables in PRD §9.1 exist with the documented columns and constraints.
- [ ] `users` has `UNIQUE(entra_tid, entra_oid)`; `list_members` has one `owner` per list;
  `tasks` enforces one occurrence per `(series_id, occurrence_due_at)`.
- [ ] Deleting a user, list, or task cascades as PRD §9.2 describes; no orphan rows are left by the
  schema.
- [ ] Defaults (`version = 1`, `importance = normal`, `theme = system`, timestamps) are enforced by
  the database, not only the application.
- [ ] A fresh local D1 applies the full migration set; re-running the migration set is a no-op.
- [ ] `npm run test:model` and `npm run test:db` pass, and the database tier ran against real local
  D1 with no skip.
- [ ] The migration SQL is reviewed as SQL, not only as a Drizzle diff.
- [ ] No endpoint or business logic is added.

## Tests (TDD) and verification

- **Model tier:** assert the Drizzle schema's tables, columns, FK actions, checks, and indexes;
  assert the generated SQL for the partial unique occurrence index and the one-owner index.
- **Database tier:** apply migrations to a fresh real local D1; insert and cascade; assert duplicate
  keys collide; assert defaults fill; re-read a row in a fresh scope.
- **Verification:** run the migration apply command against the dev D1 and record the result; the
  production apply is feature 05.

## Non-goals

- Seed data, demo users, or default lists.
- Endpoints, repositories, business rules, or import logic.
- Soft delete or trash; PRD decision 16 is immediate hard delete with content-free import
  tombstones.
- Adding indexes not justified by PRD §9.4.
