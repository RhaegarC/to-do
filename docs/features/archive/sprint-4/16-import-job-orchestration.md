# Feature 16 — Import job orchestration

**Status:** Archived (complete)

**Priority:** 16

**Depends on:** 04, 06, 07, 11

**PRD:** FR-IM-01–FR-IM-04, FR-IM-09, FR-IM-10, FR-IM-14, §10.3

**Design:** None; the wizard UI is feature 18.

## Summary

Build the resumable import job machinery: one running job per user, a bounded tick contract, a
persisted cursor/phase/counts, a request-scoped Graph token header, throttle and token-expiry
handling, cancel, and job listing. This feature does not decide what Graph content maps to; it makes
the loop safe and observable.

## Scope

- Add `POST /imports`, `GET /imports`, `GET /imports/:id`, `POST /imports/:id/tick`, and
  `POST /imports/:id/cancel`.
- Enforce one running job per user with a partial unique index; starting a second returns 409.
- Implement the tick contract from PRD §10.3: `X-Graph-Access-Token`, cursor, phase, counts, `done`,
  `paused` with `retryAfterSeconds`, and `token_expired`.
- Accept a Graph client behind an interface; honor `429`/`503` with `Retry-After`; make
  `token_expired` without a Graph call; never log or persist the token.
- Persist job state and a summary placeholder; retain the latest 10 jobs or 30 days.
- Add a single-flight guard so two ticks cannot process the same job concurrently.
- Add unit tests for the state machine and host tests for job creation, ownership, 409, tick auth,
  token header, and cancel.

## Acceptance criteria

- [ ] A user can start one job; a second returns 409 until the first completes/cancels/fails.
- [ ] A tick processes a bounded batch, persists a cursor, and resumes after a tab close.
- [ ] `429`/`503` pauses with `Retry-After`; the job does not spin.
- [ ] An expired Graph token returns `token_expired` without calling Graph; the SPA can retry with a
  fresh token.
- [ ] Only the job owner can tick/cancel/read it; a non-owner gets 404.
- [ ] The Graph token is present only in the request and never appears in D1, R2, or logs.
- [ ] Job retention and one-running constraints hold in the database tier.
- [ ] Unit, database, and host tiers pass; Graph orchestration is verified with fixtures, live Graph
  is verification-only.

## Tests (TDD) and verification

- **Unit tier:** state machine transitions, cursor validation, backoff/retry policy, token-expiry
  short-circuit, single-flight guard.
- **Database tier:** one-running partial unique index, job state updates, retention query.
- **Host tier:** start/list/get/tick/cancel; 401/403/404/409; missing token header; token not echoed.
- **External service:** Graph has no emulator. Use recorded fixtures for the orchestration path and
  record live verification against a dev account; do not claim automated Graph coverage.
- **Frontend:** none in this feature; feature 18 builds the wizard.

## Non-goals

- Mapping Graph lists/tasks/steps/links (feature 17).
- Attachment/recurrence import and wizard/summary UI (feature 18).
- Background/continuous mirroring or write-back.
- Storing a refresh token or running import without the SPA's token.
