# Feature 21 — Export and attachment manifest

**Status:** Archived (complete)

**Priority:** 21

**Depends on:** 06, 07, 11, 12, 15

**PRD:** FR-EX-01–FR-EX-03, decision 23, §12.5

**Design:** [`/Figma`](../../../../Figma); see the
[design parity contract](../../00-design-parity.md). The export
confirmation, shared-list warning, progress, and download states are UI-bearing.

## Summary

Give users a real escape hatch: one explicit action produces JSON for every list they can access,
including shared-list content, plus a manifest of short-lived attachment download links. The action
is rate-limited, audited, and preceded by a notice naming the shared lists included.

## Scope

- Add `GET /me/export` returning profile, settings, memberships, lists, tasks, steps, linked
  resources, recurrence, and attachment metadata for every accessible list.
- Add attachment manifest entries with 15-minute, user-bound signed links via
  `GET /me/export/attachments/:id?token=`.
- Expose shared lists and the caller's role in the pre-export notice; state that shared-list content
  is included (PRD decision 23).
- Rate-limit to 1 export/hour/user; write an `export_events` row; never log task content or tokens.
- No ZIP; stream or paginate large exports within Worker/D1 limits.
- Build the export confirmation, shared-list warning, progress, download, and failure states.

## Acceptance criteria

- [ ] Export includes every accessible list, including shared tasks/steps/links/recurrence and
  attachment metadata.
- [ ] Attachment links expire after 15 minutes and are bound to the requesting user.
- [ ] The pre-export notice names the shared lists included.
- [ ] A second export within the hour returns 429 with `Retry-After`.
- [ ] `export_events` records the user and counts; no token/task content is logged.
- [ ] No ZIP or bulk archive is produced.
- [ ] Unit, database, and host tiers pass; export UI matches the in-scope `/Figma` design and is
  verified manually.

## Tests (TDD) and verification

- **Unit tier:** signed-link payload/expiry, export shape, list-role inclusion, rate-limit keying.
- **Database tier:** export_events write/anonymization, membership-scoped collection, pagination.
- **Host tier:** authenticated export, 401, 429, link expiry/binding, no leakage across users.
- **Frontend:** manual export/warning/download flows against `/Figma`.

## Non-goals

- ZIP archives or a bulk attachment bundle.
- Exporting lists the user cannot access.
- A long-lived public download URL.
- Account deletion (feature 22).
