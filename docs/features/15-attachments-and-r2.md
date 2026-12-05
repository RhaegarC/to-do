# Feature 15 — Attachments and R2

**Status:** Planned

**Priority:** 15

**Depends on:** 07

**PRD:** FR-AT-01–FR-AT-08, §9.1, §9.2, §12.1, §12.6

**Design:** [`/Figma`](../../Figma); see the [design parity contract](00-design-parity.md). The
attachment pane, upload progress, download action, and delete confirmation are UI-bearing.

## Summary

Add private file attachments backed by R2: upload, download, and delete through the Worker, capped
at 25 MiB per file and 50 files per task, with membership-only access, forced-download headers, and
hard-delete cleanup. The bucket is never public.

## Scope

- Add `POST /tasks/:id/attachments` (multipart, streamed to R2), `GET /attachments/:id`, and `DELETE
  /attachments/:id`.
- Enforce 25 MiB (26,214,400 bytes), 50 attachments per task, filename length/sanitization, and
  stored content type.
- Serve downloads only to current list members with `Content-Disposition: attachment`,
  `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`, and no inline rendering.
- Store R2 keys as `attachments/{attachment_id}`; delete the row and object together; reconcile a
  failed R2 delete with the maintenance job.
- Cascade attachment deletion when a task or list is deleted.
- Add upload/download rate limits (30/min/user uploads) and a per-task count guardrail.
- Build the attachment pane, upload progress, download, delete confirmation, oversize error, and
  empty state.

## Acceptance criteria

- [ ] A 25 MiB file uploads and downloads intact; 25 MiB + 1 byte returns 413.
- [ ] The 51st attachment on a task is rejected; the 50th succeeds.
- [ ] Only current list members can download; a non-member gets 404; a viewer can download but not
  upload/delete.
- [ ] Responses force download, set `nosniff`, sanitize the filename, and never render inline.
- [ ] Deleting an attachment, task, or list removes the R2 object (or queues reconciliation).
- [ ] The bucket is private; no public or presigned public URL exists.
- [ ] The local R2 binding is exercised in tests; a live dev upload/download is verified.
- [ ] Attachment UI matches the in-scope `/Figma` design and is verified manually.
- [ ] Unit, database, host, and external-service tiers pass as applicable.

## Tests (TDD) and verification

- **Unit tier:** size boundary, attachment count, filename sanitization, content-type handling,
  download header construction.
- **Database tier:** metadata row, task/list cascade, unique R2 key, delete transaction.
- **Host tier:** upload/download/delete auth, 404/403, 413, 429, safe headers.
- **External service:** local R2 binding for automated tests; live dev R2 verification recorded.
- **Frontend:** manual upload/download/delete flows against `/Figma`.

## Non-goals

- Antivirus scanning (accepted risk, PRD §12.7).
- Public URLs, inline image/PDF rendering, or thumbnail generation.
- Importing To Do attachments (feature 18).
- Copying attachments to the next recurrence occurrence.
- ZIP export (feature 21).
