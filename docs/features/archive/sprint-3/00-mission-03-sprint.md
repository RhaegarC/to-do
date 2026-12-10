# Mission: Sprint 3 — Collaboration and task depth

**Status:** Archived — features 11–15 complete; live R2 and manual UI verification pending.

**Sprint:** 3

**Design references:** [`/Figma`](../../../../Figma) is the visual source of truth; see the
[design parity contract](../../00-design-parity.md). The shared-list indicator and role badge exist in the
prototype; share/member/invite, repeat, and attachment surfaces extend the same visual system.

## Mission

Make lists safely shareable and tasks richer. At the end of this sprint two users in different
Microsoft tenants can collaborate on one list with owner/member access, invitations,
and polling; a task can repeat with DST-safe next occurrences and series-wide deletion; and an editor
can attach private files up to 25 MiB that only current list members can reach.

## Subtask sequence

| Subtask | Scope | Depends on | Status |
|---|---|---|---|
| [11 — Memberships and roles](11-memberships-and-roles.md) | `list_members`, permission matrix, member list, remove/leave, ownership transfer, IDOR enforcement. | 06, 07 | Archived |
| [12 — Invitations and email](12-invitations-and-email.md) | Invite creation, hashed 7-day token, Resend adapter, preview, acceptance, revoke/resend, enumeration-safe responses. | 11 | Archived |
| [13 — Shared-list polling](13-shared-list-polling.md) | ETag snapshots, visible-tab polling, focus refetch, 304 handling, membership-aware snapshots. | 11, 07 | Archived |
| [14 — Recurrence engine](14-recurrence-engine.md) | RRULE series, `series_id`, unique occurrence, completion successor, DST handling, series delete, edit semantics, repeat UI. | 07 | Archived |
| [15 — Attachments and R2](15-attachments-and-r2.md) | Worker-proxied upload/download/delete, 25 MiB cap, 5/task, private R2, safe headers, cleanup, attachment UI. | 07 | Archived |

## Out of scope

- Graph import and offline writes (Sprint 4).
- Export, account deletion, abuse guardrails, accessibility/performance, and launch hardening
  (Sprint 5).
- Real-time collaboration, presence, WebSockets, or Durable Objects.
- Public share links or anonymous access.
- Per-task assignees, per-user completion, list groups, or reminders.
- Copying attachments to the next occurrence or moving recurring tasks between lists.

## Sequencing caveat

**Shared lists are eventually consistent, not real-time.** Polling (13) is the freshness mechanism;
do not describe the product as real-time. **Attachments are private and authenticated** — no public
bucket, no anonymous download, no inline HTML/SVG. **Deleting a recurring occurrence deletes the
whole series**, including completed occurrences and attachments, after a confirmation naming the
series.

## Definition of Done

- [ ] Features 11–15 meet their acceptance criteria and are archived after merge.
- [ ] The owner/member access matrix is enforced on every list, task, step, attachment, member, and
  invite route; non-members receive 404 and non-owner administration receives 403.
- [ ] Invite tokens are stored only as hashes, expire after 7 days, can be revoked/resend, and fail
  enumeration-safely for unknown, expired, and revoked tokens.
- [ ] Acceptance works across two Microsoft tenants with a matching verified email; a mismatched
  account is offered account switching and is not silently added.
- [ ] Polling returns 304 when unchanged and updates a visible shared list without a manual refresh.
- [ ] Completing a recurring occurrence creates exactly one successor; the unique
  `(series_id, occurrence_due_at)` constraint holds under concurrent completion.
- [ ] Spring-forward and fall-back cases are covered in a DST-observing timezone.
- [ ] Deleting any occurrence deletes the whole series, including completed occurrences and their
  attachments, after a confirmation naming the series.
- [ ] A 25 MiB attachment round-trips; 25 MiB + 1 byte is rejected; every member can upload/download/delete;
  a non-member gets 404; the bucket is private.
- [ ] Frontend flows match the in-scope `/Figma` design and the
  [design parity checklist](../../00-design-parity.md), verified manually.
- [ ] Unit, model, database, and host tiers pass; the database tier ran, not skipped.
- [ ] No review comments remain open and every feature PR is merged to `develop`.
