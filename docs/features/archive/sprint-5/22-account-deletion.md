# Feature 22 — Account deletion

**Status:** Archived (complete)

**Priority:** 22

**Depends on:** 11, 12, 15

**PRD:** FR-EX-04–FR-EX-07, decision 27, §9.2, §12.5

**Design:** [`/Figma`](../../../../Figma); see the
[design parity contract](../../00-design-parity.md). The
precondition list, transfer resolution, typed confirmation, and re-auth screens are UI-bearing.

## Summary

Let a user delete their account without silently destroying other people's shared lists. Deletion is
blocked while they own a shared list; they must transfer each one to another member. Then their profile,
personal lists, memberships, My Day, invites, import artifacts, and personal attachments are hard
deleted, while content they created in others' shared lists remains with attribution rendered as
**Deleted user**.

## Scope

- Add `DELETE /me` with a preconditions check: list every owned shared list; require transfer to
  another member first; unshared lists are deleted automatically. Shared lists are not offered as a
  deletion resolution.
- Require an interactive re-authentication and a typed confirmation before executing.
- Hard-delete the profile, settings, owned unshared lists, memberships, My Day rows, invites created
  by or addressed to the user, import jobs/maps/tombstones, and personal attachment R2 objects.
- Keep content in other people's shared lists; null `created_by`/`completed_by`/`uploaded_by`
  references so the UI renders "Deleted user"; keep shared-list attachments.
- Anonymize `export_events` (null the user reference); leave them for the 90-day purge.
- Disclose that D1 Time Travel backups may retain data for up to 30 days and are not used to
  resurrect accounts.
- Build the precondition list, transfer action, re-auth, typed confirmation, and completion state.

## Acceptance criteria

- [ ] Deletion is blocked while the user owns any shared list; the blockers are listed.
- [ ] After resolving owned shared lists, deletion hard-deletes personal data and R2 objects.
- [ ] Shared-list content created by the user remains and renders as "Deleted user".
- [ ] Invites created by or addressed to the user and import artifacts are removed.
- [ ] Export audit rows are anonymized, not retained with the user reference.
- [ ] Re-authentication and typed confirmation are required.
- [ ] The backup-retention disclosure is shown.
- [ ] Unit, database, and host tiers pass; deletion UI matches the in-scope `/Figma` design and is
  verified manually.

## Tests (TDD) and verification

- **Unit tier:** precondition evaluation, owned-shared-list blockers, confirmation/re-auth gating.
- **Database tier:** cascade of personal lists/settings/memberships/My Day/import artifacts;
  nulling of attribution; shared content survives; R2 cleanup; export_events anonymization.
- **Host tier:** 401, blocked deletion, successful deletion, no cross-user deletion.
- **Frontend:** manual owner-of-shared-list and member-of-someone-else's-list scenarios against
  `/Figma`.

## Non-goals

- Soft delete, trash, or a 30-day account grace period (PRD decision 16 is immediate hard delete).
- Deleting content in other people's shared lists.
- Restoring an account from backup.
- Tenant admin deletion or bulk user deletion.
