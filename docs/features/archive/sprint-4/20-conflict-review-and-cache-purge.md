# Feature 20 — Conflict review and cache purge

**Status:** Archived (complete)

**Priority:** 20

**Depends on:** 19

**PRD:** FR-OF-05, FR-OF-07, FR-OF-09

**Design:** [`/Figma`](../../Figma); see the [design parity contract](00-design-parity.md). The conflict
banner, review-draft panel, cache-purge notice, and update prompt are UI-bearing.

## Summary

Close the offline loop: when a queued mutation loses a version race, the server state wins and the
user gets a review draft to re-apply or discard. Purge cached data on sign-out, on a 403/404 for a
list, and on account deletion, and update the service worker without discarding unsynced work.

## Scope

- On 409, stop the mutation, keep the server row as authoritative, and show the local draft beside
  it with re-apply/discard actions.
- Re-apply sends a new mutation with the current server version; discard removes the queued draft.
- Purge all query/data caches on sign-out; purge a list's cache on 403/404; purge everything on
  account deletion (feature 22 owns the server flow).
- Prompt reload when a new service worker is ready; do not discard the queue.
- Add unit tests for conflict state transitions, host tests for 409/403, and manual offline-conflict
  verification.

## Acceptance criteria

- [ ] A version conflict never applies the local draft automatically; the server row is shown beside
  it.
- [ ] Re-apply sends the current server version; discard removes the draft; both paths clear the
  conflict state.
- [ ] Sign-out removes all cached task data; a 403/404 removes that list's cached data.
- [ ] A new service worker prompts reload and preserves unsynced mutations.
- [ ] Manual verification covers a two-device conflict and a membership-loss scenario.
- [ ] Unit and host tiers pass; frontend behavior matches the in-scope `/Figma` design.

## Tests (TDD) and verification

- **Unit tier:** conflict state transitions, re-apply payload/version, discard cleanup, purge keys.
- **Host tier:** 409 response shape, 403/404 for lost access.
- **Frontend:** manual conflict/review and cache-purge flows against `/Figma`.

## Non-goals

- Automatic field-level merge (PRD decision 25 selects server-wins + review).
- Background push or a server-side session.
- Offline writes on shared lists.
- Account deletion UI/server flow (feature 22).
