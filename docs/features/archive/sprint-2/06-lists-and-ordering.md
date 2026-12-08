# Feature 06 — Lists and ordering

**Status:** Archived (complete)

**Priority:** 6

**Depends on:** 04

**PRD:** FR-LT-01, FR-LT-05, §10.2

**Design:** [`/Figma`](../../../../Figma); see the [design parity contract](../../00-design-parity.md). The list
navigation, create/rename dialog, and drag-reorder interaction are UI-bearing.

## Summary

Implement personal lists: create, rename, reorder, and delete, with the owner's membership row
created atomically and fractional ordering that later shared lists reuse. This is the first
domain feature and the home for the list navigation UI.

## Scope

- Add `GET /lists`, `POST /lists`, `PATCH /lists/:id`, and `DELETE /lists/:id`.
- Create the list and its `list_members` owner row in one transaction; mark a default list and keep
  it consistent with `user_settings.default_list_id`.
- Store fractional `sort_key` values; validate format and ≤255 characters server-side; reorder with
  the current `version`.
- Enforce owner-only rename/reorder/delete; any member may read (sharing arrives in Sprint 3, but
  the membership resolver is used from the start).
- Hard-delete the list and all children; R2 cleanup is a no-op until attachments exist.
- Build the list navigation: owned lists, create, rename, reorder, delete confirmation, empty state,
  and default-list selection.
- Show a 403/404 appropriately; non-members must not learn a list exists.

## Acceptance criteria

- [ ] A user can create, rename, reorder, and hard-delete a list; deletion removes its children.
- [ ] Creating a list writes the owner membership in the same transaction; a failure rolls back
  both rows.
- [ ] A new list gets a valid fractional key; reordering between neighbours produces a key that
  sorts correctly without renumbering; a malformed key returns 422.
- [ ] The default list survives reload and is cleared if the list is deleted.
- [ ] Only the owner can rename, reorder, or delete; a non-member receives 404 and a non-owner
  member receives 403.
- [ ] List UI matches the in-scope `/Figma` design and is verified manually on desktop and mobile.
- [ ] Unit, model, database, and host tiers pass.

## Tests (TDD) and verification

- **Unit tier:** name trimming/length, sort-key format/length, reorder-key generation, default-list
  invariants.
- **Database tier:** list + owner membership transaction, cascade on delete, sort ordering, unique
  owner membership.
- **Host tier:** create/list/rename/reorder/delete; 401 anonymous; 403 non-owner; 404 non-member;
  409 stale version.
- **Frontend:** manual list flows against `/Figma`.

## Non-goals

- Sharing, invitations, or roles beyond the owner membership row (Sprint 3).
- List groups/folders, themes, or colors (backlog).
- Task counts or due-date badges inside the list navigation (Sprint 2/3 polish; add only if the
  design includes them).
