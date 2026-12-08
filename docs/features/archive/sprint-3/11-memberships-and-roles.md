# Feature 11 — Memberships and roles

**Status:** Archived (complete)

**Priority:** 11

**Depends on:** 06, 07

**PRD:** FR-SH-01, FR-SH-04–FR-SH-09, §12.2

**Design:** [`/Figma`](../../../../Figma); see the [design parity contract](../../00-design-parity.md). The share
dialog, member list, role selector, transfer/leave/remove confirmations, and role badges are
UI-bearing.

## Summary

Introduce the sharing boundary: `list_members` with owner/editor/viewer roles, a centralized
membership resolver used by every route, member listing, role changes, removal, leaving, and
ownership transfer. This feature creates the permission matrix that all later features inherit.

## Scope

- Add `GET /lists/:id/members`, `PATCH /lists/:id/members/:userId` for editor/viewer role changes,
  `DELETE /lists/:id/members/:userId` for owner removal, `POST /lists/:id/leave` for non-owner
  members, and `POST /lists/:id/transfer`.
- Centralize authorization in a single membership resolver; every list/task/step/attachment route
  uses it. Non-members receive 404; insufficient roles receive 403.
- Enforce one owner per list; transfer is atomic and demotes the previous owner to editor.
- The owner cannot leave; they must transfer or delete the list.
- Removing a member invalidates access immediately; the client purges that list's cache on the next
  403/404.
- Build the share dialog shell, member list, role badges, role change, remove/leave/transfer flows,
  and confirmations. Invitations themselves are feature 12; the share dialog can ship without the
  email form until then.
- Add IDOR tests for every member route and for list/task/step access as a non-member.

## Acceptance criteria

- [ ] The full owner/editor/viewer matrix in PRD Appendix B is enforced; a viewer cannot write and
  an editor cannot manage members, rename/delete, or transfer.
- [ ] A non-member receives 404 for every list/task/step/attachment route; a member with
  insufficient role receives 403.
- [ ] Exactly one owner exists per list; transfer is atomic and the previous owner becomes editor.
- [ ] The owner cannot leave; an editor/viewer can leave; removal is immediate.
- [ ] Removing a member or leaving does not delete the list or its content.
- [ ] Shared completion and private My Day remain as specified (from features 07/08).
- [ ] Member/role UI matches the in-scope `/Figma` design and is verified manually.
- [ ] Unit, model, database, and host tiers pass; IDOR tests are present.

## Tests (TDD) and verification

- **Unit tier:** permission matrix for every action; ownership transfer rules; leave/remove rules.
- **Model/Database tier:** one-owner partial unique index; membership primary key; cascade on user
  or list delete; transfer transaction.
- **Host tier:** role matrix across list/task/step routes; 403/404 policy; IDOR fixtures with two
  users and two lists; anonymous 401.
- **Frontend:** manual member/role/transfer/leave flows against `/Figma`.

## Non-goals

- Invitations, invite tokens, Resend, and acceptance (feature 12).
- Polling (feature 13).
- Per-task assignees or per-user completion (backlog / non-goals).
- Public share links or anonymous access.
- Tenant admin controls or directory search.
