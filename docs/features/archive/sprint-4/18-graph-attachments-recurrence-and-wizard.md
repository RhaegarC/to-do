# Feature 18 — Graph attachments, recurrence, and wizard

**Status:** Archived (complete)

**Priority:** 18

**Depends on:** 14, 15, 17

**PRD:** FR-IM-06, FR-IM-11–FR-IM-13, FR-IM-15, FR-AT-06, FR-RC-07, decision 26

**Design:** [`/Figma`](../../Figma); see the [design parity contract](00-design-parity.md). The import
wizard, options step, progress screen, summary, and shared-copy warning are UI-bearing.

## Summary

Finish the migration experience: stream Graph attachments into R2, preserve and classify imported
recurrence, offer the shared-list opt-in, and give the user a wizard with progress, a clear summary,
and a resume path. This is the user-facing payoff of the import.

## Scope

- Stream each attachment's `$value` from Graph into R2 when ≤25 MiB; create a metadata-only row with
  `import_status = skipped_too_large` above the cap; record failures as `skipped_error`.
- Map `todoTask.recurrence` to `recurrence_raw`, `recurrence_rule` when normalizable, timezone, and
  `recurrence_import_status` (`ok`/`unsupported`). Flag unsupported patterns in the summary; keep
  the raw JSON for a later version.
- Add the shared-with-you opt-in to the job options and the explicit warning that membership cannot
  be reconstructed.
- Build the wizard: intro/consent, options (include shared), progress with phase/counts, pause/
  resume, cancel, token-expiry re-auth prompt, and the summary (lists/tasks/steps/links/attachments/
  recurrences/skips with reasons).
- Include the time-limited warning: the To Do API retires on an unannounced date.
- Add unit mapping tests for attachment/recurrence, database attachment rows and R2 local binding,
  host tests for the wizard endpoints, and live verification against dev accounts.

## Acceptance criteria

- [ ] Attachments ≤25 MiB import into R2 and download; >25 MiB creates a metadata-only record and a
  summary entry; errors do not abort the job.
- [ ] Supported recurrence imports and generates a valid next occurrence; unsupported recurrence
  imports with the raw value preserved and a summary flag.
- [ ] The shared opt-in is off by default and the warning is shown before it is enabled.
- [ ] The wizard resumes after a tab close, re-authenticates on `token_expired`, and shows accurate
  counts and skips.
- [ ] The summary names every skip reason and the shared-copy warning.
- [ ] The time-limited import warning is visible.
- [ ] Unit, database, host, and external-service verification pass; live work/personal imports are
  recorded.
- [ ] The wizard UI matches the in-scope `/Figma` design and is verified manually.

## Tests (TDD) and verification

- **Unit tier:** attachment cap/status, recurrence normalization/status, summary wording/counts.
- **Database tier:** attachment metadata rows, skipped records, R2 key uniqueness, recurrence raw
  preservation.
- **Host tier:** options, progress, cancel, summary, shared opt-in; 401/403/404/409.
- **External service:** local R2 binding for automated tests; live Graph import and live R2 upload
  are verification-only and recorded.
- **Frontend:** manual wizard/progress/summary flows against `/Figma`.

## Non-goals

- Importing reminder delivery (timestamps only), My Day history, list groups, themes, or manual
  order.
- Reconstructing shared-list membership.
- Updating changed source items on re-import.
- ZIP export or bulk attachment download.
